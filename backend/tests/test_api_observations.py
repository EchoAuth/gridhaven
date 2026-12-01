from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient
from sqlalchemy import func, select
from test_api_ports import canvas, node, setup

from gridhaven.checks.scheduler import purge_old
from gridhaven.db import SessionLocal, get_engine
from gridhaven.models import NodePort, PortSource


def post(client: TestClient, node_id: int, items: list[dict], **kw):
    body = {"source": "lldp", "items": items} | kw
    return client.post(f"/api/nodes/{node_id}/ports/observations", json=body)


def count(source: PortSource | None = None) -> int:
    with SessionLocal(bind=get_engine()) as s:
        q = select(func.count()).select_from(NodePort)
        if source is not None:
            q = q.where(NodePort.source == source)
        return s.scalar(q)


def test_auth_and_errors(client: TestClient, anon_client: TestClient) -> None:
    _, sw, _ = setup(client)
    assert post(client, 9999, [{"port": "lan:1"}]).status_code == 404
    bare = node(client, sw["canvas_id"], "bare")
    assert post(client, bare["id"], [{"port": "lan:1"}]).status_code == 409
    assert post(client, sw["id"], [{"port": "lan:1"}], source="manual").status_code == 422
    assert post(client, sw["id"], [{"port": "lan:1"}], source="snmp").status_code == 422
    assert post(client, sw["id"], []).status_code == 422
    client.post("/api/auth/logout")
    assert post(anon_client, sw["id"], [{"port": "lan:1"}]).status_code == 401


def test_share_key_forbidden(client: TestClient) -> None:
    _, sw, _ = setup(client)
    key = client.post("/api/share").json()["key"]
    client.cookies.clear()
    res = client.post(
        f"/api/nodes/{sw['id']}/ports/observations",
        json={"source": "lldp", "items": [{"port": "lan:1"}]},
        headers={"X-Share-Key": key},
    )
    assert res.status_code in (401, 403)


def test_lldp_resolves_by_name_and_port(client: TestClient) -> None:
    _, sw, peer = setup(client)
    res = post(
        client,
        sw["id"],
        [{"port": "lan:1", "state": "up", "name": "peer", "port_id": "lan:3", "macs": ["bad"]}],
    )
    assert res.status_code == 200, res.text
    assert res.json() == {
        "accepted": 1,
        "resolved": 1,
        "unresolved": 0,
        "removed": 0,
        "rejected": [],
    }
    row = client.get(f"/api/nodes/{sw['id']}/ports").json()["ports"][0]
    assert row["connected"] == {"node_id": peer["id"], "label": "peer", "port_key": "lan:3"}
    assert [o["source"] for o in row["sources"]] == ["lldp"]
    assert row["sources"][0]["remote_name"] == "peer"
    assert row["sources"][0]["remote_macs"] == []


def test_upsert_no_duplicates(client: TestClient) -> None:
    _, sw, _ = setup(client)
    post(client, sw["id"], [{"port": "lan:1", "state": "up"}])
    post(client, sw["id"], [{"port": "lan:1", "state": "down", "vlan_id": 10}])
    assert count(PortSource.lldp) == 1
    row = client.get(f"/api/nodes/{sw['id']}/ports").json()["ports"][0]
    assert row["state"] == "down" and row["vlan_id"] == 10


def test_rejects_bad_port_only(client: TestClient) -> None:
    _, sw, _ = setup(client)
    res = post(client, sw["id"], [{"port": "lan:1"}, {"port": "nope:9"}, {"port": "lan:2"}])
    data = res.json()
    assert res.status_code == 200
    assert data["accepted"] == 2
    assert [r["index"] for r in data["rejected"]] == [1]
    assert count(PortSource.lldp) == 2


def test_replace_scoped_to_source(client: TestClient) -> None:
    _, sw, _ = setup(client)
    client.put(f"/api/nodes/{sw['id']}/ports/lan/4", json={"description": "keep"})
    post(client, sw["id"], [{"port": "lan:1"}, {"port": "lan:2"}])
    post(client, sw["id"], [{"port": "lan:1"}], source="cdp")
    res = post(client, sw["id"], [{"port": "lan:1"}], replace=True)
    assert res.json()["removed"] == 1
    assert count(PortSource.lldp) == 1
    assert count(PortSource.cdp) == 1
    assert count(PortSource.manual) == 1


def test_manual_outranks_lldp(client: TestClient) -> None:
    _, sw, peer = setup(client)
    other = node(client, sw["canvas_id"], "third", model_slug="my-switch")
    post(client, sw["id"], [{"port": "lan:1", "name": "peer"}])
    client.put(f"/api/nodes/{sw['id']}/ports/lan/1", json={"connected_node_id": other["id"]})
    row = client.get(f"/api/nodes/{sw['id']}/ports").json()["ports"][0]
    assert row["connected"]["node_id"] == other["id"]


def test_unresolved_list(client: TestClient) -> None:
    cid, sw, _ = setup(client)
    post(client, sw["id"], [{"port": "lan:1", "name": "peer"}, {"port": "lan:2", "name": "ghost"}])
    post(client, sw["id"], [{"port": "lan:3"}])  # nothing to resolve: not listed
    res = client.get(f"/api/canvases/{cid}/neighbours/unresolved")
    assert res.status_code == 200
    data = res.json()
    assert [(d["port_key"], d["name"], d["source"]) for d in data] == [("lan:2", "ghost", "lldp")]
    assert data[0]["node_label"] == "sw"
    assert client.get("/api/canvases/9999/neighbours/unresolved").status_code == 404
    assert canvas  # keep import used


def test_purge_expires_observations_only(client: TestClient) -> None:
    _, sw, _ = setup(client)
    now = datetime.now(UTC)
    old = (now - timedelta(hours=30)).isoformat()
    post(client, sw["id"], [{"port": "lan:1"}], observed_at=old)
    post(client, sw["id"], [{"port": "lan:2"}])
    client.put(f"/api/nodes/{sw['id']}/ports/lan/3", json={"description": "m"})
    with SessionLocal(bind=get_engine()) as s:
        for r in s.scalars(select(NodePort).where(NodePort.source == PortSource.manual)):
            r.observed_at = now - timedelta(days=90)
        s.commit()
        purge_old(s, now, 14, 24)
    assert count(PortSource.lldp) == 1
    assert count(PortSource.manual) == 1


def test_resolve_after_node_created(client: TestClient) -> None:
    cid, sw, _ = setup(client)
    mac = "aa:bb:cc:00:11:22"
    post(client, sw["id"], [{"port": "lan:1", "name": "new-box", "macs": [mac]}])
    assert len(client.get(f"/api/canvases/{cid}/neighbours/unresolved").json()) == 1
    res = client.post(f"/api/canvases/{cid}/neighbours/resolve")
    assert res.status_code == 200 and res.json() == {"checked": 1, "resolved": 0}
    made = node(client, cid, "other-name", mac=mac)
    res = client.post(f"/api/canvases/{cid}/neighbours/resolve")
    assert res.json() == {"checked": 1, "resolved": 1}
    assert client.get(f"/api/canvases/{cid}/neighbours/unresolved").json() == []
    row = client.get(f"/api/nodes/{sw['id']}/ports").json()["ports"][0]
    assert row["connected"]["node_id"] == made["id"]


def test_resolve_errors_and_share(client: TestClient) -> None:
    cid, _, _ = setup(client)
    assert client.post("/api/canvases/9999/neighbours/resolve").status_code == 404
    key = client.post("/api/share").json()["key"]
    client.cookies.clear()
    res = client.post(f"/api/canvases/{cid}/neighbours/resolve", headers={"X-Share-Key": key})
    assert res.status_code in (401, 403)
