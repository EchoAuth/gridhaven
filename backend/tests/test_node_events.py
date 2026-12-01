from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from gridhaven.checks import scheduler
from gridhaven.checks.probes import ProbeResult
from gridhaven.checks.scheduler import purge_old, run_check
from gridhaven.db import SessionLocal, get_engine, utcnow
from gridhaven.models import (
    Canvas,
    Check,
    CheckKind,
    CheckState,
    DiscoveredHost,
    Link,
    Node,
    NodeEvent,
    NodeType,
    ScanJob,
)

T0 = datetime(2030, 1, 1, tzinfo=UTC)


def app_session() -> Session:
    return SessionLocal(bind=get_engine())


def canvas(client: TestClient) -> int:
    return client.post("/api/canvases", json={"name": "Lab"}).json()["id"]


def changes(client: TestClient, cid: int, **params) -> list[dict]:
    res = client.get(f"/api/canvases/{cid}/changes", params=params)
    assert res.status_code == 200
    return res.json()


def test_create_patch_ip_delete_in_order(client: TestClient) -> None:
    cid = canvas(client)
    nid = client.post(
        f"/api/canvases/{cid}/nodes",
        json={"type": "nas", "label": "nas", "ip": "10.0.0.5"},
    ).json()["id"]
    client.patch(f"/api/nodes/{nid}", json={"label": "nas2"})  # no ip change, no event
    client.patch(f"/api/nodes/{nid}", json={"ip": "10.0.0.6"})
    client.delete(f"/api/nodes/{nid}")
    got = changes(client, cid)
    assert [e["kind"] for e in got] == ["deleted", "ip_changed", "created"]
    assert got[1]["detail"] == "10.0.0.5 -> 10.0.0.6"
    assert got[2]["node_label"] == "nas"
    assert got[0]["node_id"] is None and got[0]["node_label"] == "nas2"


def test_ip_change_from_empty_reads_none(client: TestClient) -> None:
    cid = canvas(client)
    nid = client.post(f"/api/canvases/{cid}/nodes", json={"type": "vm", "label": "v"}).json()["id"]
    client.patch(f"/api/nodes/{nid}", json={"ip": "10.0.0.9"})
    assert changes(client, cid)[0]["detail"] == "none -> 10.0.0.9"


def make_check(session: Session) -> Check:
    c = Canvas(name="c")
    session.add(c)
    session.flush()
    node = Node(canvas_id=c.id, type=NodeType.vm, label="core-sw")
    session.add(node)
    session.flush()
    check = Check(node_id=node.id, kind=CheckKind.tcp, target="127.0.0.1", port=1)
    session.add(check)
    session.commit()
    return check


def script(monkeypatch: pytest.MonkeyPatch, *states: CheckState) -> None:
    it = iter(states)

    async def fake(_check):
        return ProbeResult(next(it), 1.0, "")

    monkeypatch.setattr(scheduler, "run_probe", fake)


async def test_down_then_up_records_two_events(
    session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    check = make_check(session)
    script(monkeypatch, CheckState.up, CheckState.down, CheckState.down, CheckState.up)
    for i in range(4):
        await run_check(session, check, T0 + timedelta(seconds=60 * i))
    rows = list(session.scalars(select(NodeEvent).order_by(NodeEvent.id)))
    assert [r.kind for r in rows] == ["down", "up"]
    assert rows[0].node_label == "core-sw" and rows[0].detail == "tcp 127.0.0.1"


async def test_unknown_to_up_is_not_an_event(
    session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    check = make_check(session)
    script(monkeypatch, CheckState.up)
    await run_check(session, check, T0)
    assert session.scalar(select(func.count()).select_from(NodeEvent)) == 0


def test_discovery_accept_records_created(client: TestClient) -> None:
    session = app_session()
    cid = canvas(client)
    host = DiscoveredHost(ip="10.0.0.40", hostname="printer", source="scan")
    session.add(host)
    session.commit()
    res = client.post(f"/api/discovery/hosts/{host.id}/accept", json={"canvas_id": cid})
    assert res.status_code == 201
    got = changes(client, cid)
    assert [(e["kind"], e["detail"], e["node_label"]) for e in got] == [
        ("created", "via scan", "printer")
    ]


def test_bulk_accept_records_created(client: TestClient) -> None:
    session = app_session()
    cid = canvas(client)
    hosts = [DiscoveredHost(ip=f"10.0.0.{i}", source="scan") for i in (50, 51)]
    session.add_all(hosts)
    session.commit()
    client.post(
        "/api/discovery/hosts/bulk",
        json={"ids": [h.id for h in hosts], "action": "accept", "canvas_id": cid},
    )
    assert len(changes(client, cid)) == 2


def test_changes_limit_and_404(client: TestClient) -> None:
    cid = canvas(client)
    for i in range(5):
        client.post(f"/api/canvases/{cid}/nodes", json={"type": "vm", "label": f"n{i}"})
    assert len(changes(client, cid)) == 5
    got = changes(client, cid, limit=2)
    assert [e["node_label"] for e in got] == ["n4", "n3"]
    assert client.get(f"/api/canvases/{cid}/changes", params={"limit": 0}).status_code == 422
    assert client.get(f"/api/canvases/{cid}/changes", params={"limit": 101}).status_code == 422
    assert client.get("/api/canvases/999/changes").status_code == 404
    assert client.get("/api/canvases/999/summary").status_code == 404


def test_summary_counts_and_last_scan(client: TestClient) -> None:
    session = app_session()
    cid = canvas(client)
    ids = [
        client.post(f"/api/canvases/{cid}/nodes", json={"type": "vm", "label": f"n{i}"}).json()[
            "id"
        ]
        for i in range(5)
    ]
    session.add(Link(canvas_id=cid, source_id=ids[0], target_id=ids[1]))
    s = CheckState
    plan = [
        (ids[0], [s.up]),
        (ids[1], [s.up, s.down]),
        (ids[2], [s.unknown]),
        (ids[3], [s.up, s.up]),
    ]
    for node_id, states in plan:
        for st in states:
            session.add(
                Check(node_id=node_id, kind=CheckKind.tcp, target="x", port=1, last_state=st)
            )
    now = utcnow()
    session.add_all(
        [
            ScanJob(cidr="10.0.0.0/24", status="done", finished_at=now - timedelta(hours=2)),
            ScanJob(cidr="192.168.1.0/24", status="done", finished_at=now - timedelta(minutes=3)),
            ScanJob(cidr="172.16.0.0/24", status="running"),
        ]
    )
    session.commit()
    body = client.get(f"/api/canvases/{cid}/summary").json()
    assert body | {"last_scan_at": None} == {
        "nodes": 5,
        "up": 2,
        "down": 1,
        "degraded": 0,
        "unknown": 2,
        "links": 1,
        "last_scan_at": None,
        "last_scan_cidr": "192.168.1.0/24",
    }
    assert body["last_scan_at"] is not None


def test_summary_without_scans(client: TestClient) -> None:
    cid = canvas(client)
    body = client.get(f"/api/canvases/{cid}/summary").json()
    assert body["nodes"] == 0 and body["last_scan_at"] is None and body["last_scan_cidr"] is None


def test_purge_drops_events_older_than_30_days(session: Session) -> None:
    check = make_check(session)
    node = session.get(Node, check.node_id)
    assert node is not None
    now = utcnow()
    for age in (31, 29):
        session.add(
            NodeEvent(
                canvas_id=node.canvas_id,
                node_id=node.id,
                node_label="x",
                kind="down",
                at=now - timedelta(days=age),
            )
        )
    session.commit()
    purge_old(session, now, 14)
    assert session.scalar(select(func.count()).select_from(NodeEvent)) == 1


def test_canvas_delete_cascades_events(client: TestClient) -> None:
    session = app_session()
    cid = canvas(client)
    client.post(f"/api/canvases/{cid}/nodes", json={"type": "vm", "label": "a"})
    client.delete(f"/api/canvases/{cid}")
    session.expire_all()
    assert session.scalar(select(func.count()).select_from(NodeEvent)) == 0
