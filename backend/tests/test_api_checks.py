import pytest
from fastapi.testclient import TestClient

from gridhaven.checks import scheduler
from gridhaven.checks.probes import ProbeResult
from gridhaven.models import CheckState


def setup_node(client: TestClient, name: str = "Lab") -> tuple[int, int]:
    cid = client.post("/api/canvases", json={"name": name}).json()["id"]
    nid = client.post(f"/api/canvases/{cid}/nodes", json={"type": "vm", "label": "n"}).json()["id"]
    return cid, nid


def add(client: TestClient, nid: int, **kw) -> dict:
    body = {"kind": "http", "target": "http://x.test"} | kw
    res = client.post(f"/api/nodes/{nid}/checks", json=body)
    assert res.status_code == 201, res.text
    return res.json()


def test_crud_round_trip(client: TestClient) -> None:
    _, nid = setup_node(client)
    c = add(client, nid, expect_status=200, keyword="ok")
    assert c["interval_s"] == 60 and c["timeout_s"] == 5 and c["enabled"] is True
    assert c["last_state"] == "unknown" and c["last_change_at"] is None
    assert c["created_at"].endswith("Z")
    assert client.get(f"/api/checks/{c['id']}").json() == c
    assert client.get(f"/api/nodes/{nid}/checks").json() == [c]
    res = client.patch(f"/api/checks/{c['id']}", json={"interval_s": 120, "keyword": None})
    assert res.status_code == 200
    assert res.json()["interval_s"] == 120 and res.json()["keyword"] is None
    assert client.delete(f"/api/checks/{c['id']}").status_code == 204
    assert client.get(f"/api/checks/{c['id']}").status_code == 404


@pytest.mark.parametrize(
    "body",
    [
        {"kind": "tcp", "target": "h"},
        {"kind": "tcp", "target": "h", "port": 0},
        {"kind": "tcp", "target": "h", "port": 65536},
        {"kind": "icmp", "target": "h", "port": 80},
        {"kind": "http", "target": "h.test"},
        {"kind": "http", "target": "http://h", "port": 80},
        {"kind": "icmp", "target": "h", "expect_status": 200},
        {"kind": "tcp", "target": "h", "port": 1, "keyword": "x"},
        {"kind": "http", "target": "http://h", "expect_status": 99},
        {"kind": "http", "target": "http://h", "expect_status": 600},
        {"kind": "icmp", "target": ""},
        {"kind": "icmp", "target": "h" * 256},
        {"kind": "icmp", "target": "h", "interval_s": 9},
        {"kind": "icmp", "target": "h", "interval_s": 86401},
        {"kind": "icmp", "target": "h", "timeout_s": 0},
        {"kind": "icmp", "target": "h", "timeout_s": 61, "interval_s": 100},
        {"kind": "icmp", "target": "h", "interval_s": 10, "timeout_s": 10},
        {"kind": "ftp", "target": "h"},
    ],
)
def test_create_422(client: TestClient, body: dict) -> None:
    _, nid = setup_node(client)
    assert client.post(f"/api/nodes/{nid}/checks", json=body).status_code == 422


def test_patch_revalidates(client: TestClient) -> None:
    _, nid = setup_node(client)
    c = add(client, nid)
    url = f"/api/checks/{c['id']}"
    assert client.patch(url, json={"kind": "tcp"}).status_code == 422
    assert client.patch(url, json={"timeout_s": 60}).status_code == 422
    assert client.patch(url, json={"target": "nope"}).status_code == 422
    assert client.patch(url, json={"target": None}).status_code == 422
    ok = client.patch(url, json={"kind": "tcp", "target": "h", "port": 22, "expect_status": None})
    assert ok.status_code == 200 and ok.json()["port"] == 22


def test_404s(client: TestClient) -> None:
    body = {"kind": "icmp", "target": "h"}
    assert client.get("/api/nodes/99/checks").status_code == 404
    assert client.post("/api/nodes/99/checks", json=body).status_code == 404
    assert client.get("/api/checks/99").status_code == 404
    assert client.patch("/api/checks/99", json={}).status_code == 404
    assert client.delete("/api/checks/99").status_code == 404
    assert client.post("/api/checks/99/run").status_code == 404
    assert client.get("/api/checks/99/results").status_code == 404
    assert client.get("/api/canvases/99/status").status_code == 404


def test_run_and_results(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _, nid = setup_node(client)
    c = add(client, nid, enabled=False)
    states = iter([CheckState.up, CheckState.down, CheckState.down])

    async def fake(_check):
        return ProbeResult(next(states), 2.5, "HTTP 200")

    monkeypatch.setattr(scheduler, "run_probe", fake)
    first = client.post(f"/api/checks/{c['id']}/run")
    assert first.status_code == 200
    assert first.json()["state"] == "up" and first.json()["latency_ms"] == 2.5
    assert first.json()["at"].endswith("Z")
    client.post(f"/api/checks/{c['id']}/run")
    client.post(f"/api/checks/{c['id']}/run")
    assert client.get(f"/api/checks/{c['id']}").json()["last_state"] == "down"

    res = client.get(f"/api/checks/{c['id']}/results").json()
    assert [r["state"] for r in res] == ["down", "down", "up"]
    assert res[-1]["id"] == first.json()["id"]
    assert len(client.get(f"/api/checks/{c['id']}/results?limit=2").json()) == 2
    assert client.get(f"/api/checks/{c['id']}/results?limit=0").status_code == 422
    assert client.get(f"/api/checks/{c['id']}/results?limit=1001").status_code == 422
    future = client.get(f"/api/checks/{c['id']}/results", params={"since": "2999-01-01T00:00:00Z"})
    assert future.json() == []
    past = client.get(f"/api/checks/{c['id']}/results", params={"since": "2000-01-01T00:00:00Z"})
    assert len(past.json()) == 3


def test_canvas_status_and_cascade(client: TestClient, session) -> None:
    from sqlalchemy import func, select

    from gridhaven.db import SessionLocal, get_engine
    from gridhaven.models import Check

    cid, n1 = setup_node(client)
    n2 = client.post(f"/api/canvases/{cid}/nodes", json={"type": "vm", "label": "b"}).json()["id"]
    n3 = client.post(f"/api/canvases/{cid}/nodes", json={"type": "vm", "label": "c"}).json()["id"]
    n4 = client.post(f"/api/canvases/{cid}/nodes", json={"type": "vm", "label": "d"}).json()["id"]
    a, b = add(client, n1), add(client, n1)
    c = add(client, n2)
    add(client, n3, enabled=False)
    assert client.get(f"/api/canvases/{cid}/status").json() == [
        {"node_id": n1, "state": "unknown", "checks": 2, "last_seen": None, "last_change_at": None},
        {"node_id": n2, "state": "unknown", "checks": 1, "last_seen": None, "last_change_at": None},
    ]
    engine = get_engine()
    with SessionLocal(bind=engine) as s:
        for cid_, st in (
            (a["id"], CheckState.up),
            (b["id"], CheckState.down),
            (c["id"], CheckState.up),
        ):
            s.get(Check, cid_).last_state = st
        s.commit()
    got = {r["node_id"]: r["state"] for r in client.get(f"/api/canvases/{cid}/status").json()}
    assert got == {n1: "down", n2: "up"}
    assert n4 not in got and n3 not in got

    assert client.delete(f"/api/nodes/{n1}").status_code == 204
    with SessionLocal(bind=engine) as s:
        assert s.scalar(select(func.count()).select_from(Check).where(Check.node_id == n1)) == 0
    assert client.get(f"/api/checks/{a['id']}").status_code == 404


def test_canvas_status_last_seen(client: TestClient) -> None:
    from datetime import UTC, datetime

    from gridhaven.db import SessionLocal, get_engine
    from gridhaven.models import CheckResult

    cid, n1 = setup_node(client)
    n2 = client.post(f"/api/canvases/{cid}/nodes", json={"type": "vm", "label": "b"}).json()["id"]
    a, b, c = add(client, n1), add(client, n1), add(client, n2)
    t1 = datetime(2026, 1, 1, 10, 0, tzinfo=UTC)
    t2 = datetime(2026, 1, 1, 11, 0, tzinfo=UTC)
    t3 = datetime(2026, 1, 1, 12, 0, tzinfo=UTC)
    with SessionLocal(bind=get_engine()) as s:
        s.add(CheckResult(check_id=a["id"], at=t1, state=CheckState.up))
        s.add(CheckResult(check_id=b["id"], at=t2, state=CheckState.up))
        s.add(CheckResult(check_id=b["id"], at=t3, state=CheckState.down))
        s.add(CheckResult(check_id=c["id"], at=t3, state=CheckState.down))
        s.commit()
    got = {r["node_id"]: r for r in client.get(f"/api/canvases/{cid}/status").json()}
    assert got[n1]["last_seen"] == "2026-01-01T11:00:00Z"
    assert got[n2]["last_seen"] is None
