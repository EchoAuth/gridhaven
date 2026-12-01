from fastapi.testclient import TestClient
from sqlalchemy import func, select

from gridhaven.db import SessionLocal, get_engine
from gridhaven.models import NodePort
from gridhaven.seed import seed_demo


def canvas(client: TestClient, name: str = "Lab") -> int:
    return client.post("/api/canvases", json={"name": name}).json()["id"]


def node(client: TestClient, cid: int, label: str, type_: str = "vm", **kw) -> dict:
    res = client.post(f"/api/canvases/{cid}/nodes", json={"type": type_, "label": label, **kw})
    assert res.status_code == 201, res.text
    return res.json()


def body() -> dict:
    return {
        "slug": "my-switch",
        "vendor": "Acme",
        "name": "Box",
        "kind": "switch",
        "height_u": 1,
        "groups": [{"id": "lan", "type": "rj45", "count": 4, "poe": "1-2"}],
    }


def setup(client: TestClient) -> tuple[int, dict, dict]:
    assert client.post("/api/models", json=body()).status_code == 201
    cid = canvas(client)
    sw = node(client, cid, "sw", "switch", model_slug="my-switch")
    peer = node(client, cid, "peer", "server", model_slug="my-switch")
    return cid, sw, peer


def url(node_id: int, key: str = "lan/1") -> str:
    return f"/api/nodes/{node_id}/ports/{key}"


def test_requires_auth(anon_client: TestClient) -> None:
    assert anon_client.get("/api/nodes/1/ports").status_code == 401


def test_get_statuses(client: TestClient) -> None:
    cid, sw, _ = setup(client)
    res = client.get(f"/api/nodes/{sw['id']}/ports")
    assert res.status_code == 200
    data = res.json()
    assert data["node_id"] == sw["id"] and data["model_slug"] == "my-switch"
    assert [p["key"] for p in data["ports"]] == ["lan:1", "lan:2", "lan:3", "lan:4"]
    assert data["ports"][0]["poe_capable"] is True
    assert client.get("/api/nodes/9999/ports").status_code == 404
    bare = node(client, cid, "bare")
    assert client.get(f"/api/nodes/{bare['id']}/ports").json() == {
        "node_id": bare["id"],
        "model_slug": None,
        "ports": [],
    }


def test_missing_catalog_model_gives_empty_ports(client: TestClient) -> None:
    _, sw, _ = setup(client)
    assert client.delete("/api/models/my-switch").status_code == 409
    with SessionLocal(bind=get_engine()) as s:
        from gridhaven.models import Node

        s.get(Node, sw["id"]).model_slug = "gone-model"
        s.commit()
    data = client.get(f"/api/nodes/{sw['id']}/ports").json()
    assert data["model_slug"] == "gone-model" and data["ports"] == []


def test_put_upserts_and_merges(client: TestClient) -> None:
    _, sw, peer = setup(client)
    res = client.put(
        url(sw["id"]),
        json={
            "state": "up",
            "speed_mbps": 1000,
            "poe_watts": 7.5,
            "vlan_id": 10,
            "tagged_vlans": [20, 30],
            "description": "uplink",
            "connected_node_id": peer["id"],
            "connected_port_key": "lan:2",
        },
    )
    assert res.status_code == 200, res.text
    row = res.json()
    assert row["key"] == "lan:1" and row["panel_state"] == "known"
    assert row["connected"] == {"node_id": peer["id"], "label": "peer", "port_key": "lan:2"}
    assert row["sources"][0]["source"] == "manual" and row["tagged_vlans"] == [20, 30]
    again = client.put(url(sw["id"]), json={"description": "renamed"}).json()
    assert again["description"] == "renamed" and again["vlan_id"] == 10
    assert len(again["sources"]) == 1
    cleared = client.put(url(sw["id"]), json={"connected_node_id": None}).json()
    assert cleared["connected"] is None and cleared["panel_state"] == "unidentified"


def test_put_errors(client: TestClient) -> None:
    cid, sw, peer = setup(client)
    bare = node(client, cid, "bare")
    other = node(client, canvas(client, "Other"), "elsewhere", model_slug="my-switch")
    assert client.put(url(9999), json={}).status_code == 404
    assert client.put(url(sw["id"], "lan/99"), json={}).status_code == 404
    assert client.put(url(sw["id"], "nope/1"), json={}).status_code == 404
    assert client.put(url(bare["id"]), json={}).status_code == 409
    sid = sw["id"]
    for bad in (
        {"poe_watts": 5},  # filled in below for lan/3
        {"speed_mbps": 0},
        {"vlan_id": 4095},
        {"poe_watts": 101},
        {"tagged_vlans": [0]},
        {"tagged_vlans": [5, 5]},
        {"connected_node_id": sid},
        {"connected_node_id": other["id"]},
        {"connected_node_id": 9999},
        {"connected_port_key": "lan:1"},
        {"connected_node_id": peer["id"], "connected_port_key": "lan:77"},
    ):
        target = url(sid, "lan/3") if bad.get("poe_watts") == 5 else url(sid)
        assert client.put(target, json=bad).status_code == 422, bad
    assert client.put(url(sid), json={"poe_watts": 5}).status_code == 200


def test_delete(client: TestClient) -> None:
    _, sw, _ = setup(client)
    assert client.delete(url(sw["id"])).status_code == 404
    client.put(url(sw["id"]), json={"state": "up"})
    assert client.delete(url(sw["id"])).status_code == 204
    assert client.delete(url(sw["id"])).status_code == 404
    assert client.delete(url(9999)).status_code == 404
    assert client.get(f"/api/nodes/{sw['id']}/ports").json()["ports"][0]["state"] == "unknown"


def test_cascade_and_set_null(client: TestClient) -> None:
    _, sw, peer = setup(client)
    client.put(url(sw["id"]), json={"connected_node_id": peer["id"]})
    client.put(url(peer["id"]), json={"state": "up"})
    assert client.delete(f"/api/nodes/{peer['id']}").status_code == 204
    with SessionLocal(bind=get_engine()) as s:
        rows = list(s.scalars(select(NodePort)))
        assert [r.node_id for r in rows] == [sw["id"]]
        assert rows[0].connected_node_id is None
    assert client.get(f"/api/nodes/{sw['id']}/ports").json()["ports"][0]["connected"] is None
    assert client.delete(f"/api/nodes/{sw['id']}").status_code == 204
    with SessionLocal(bind=get_engine()) as s:
        assert s.scalar(select(func.count()).select_from(NodePort)) == 0


def test_share_key_reads_only(client: TestClient) -> None:
    _, sw, _ = setup(client)
    key = client.post("/api/share").json()["key"]
    client.cookies.clear()
    h = {"X-Share-Key": key}
    assert client.get(f"/api/nodes/{sw['id']}/ports", headers=h).status_code == 200
    assert client.put(url(sw["id"]), json={"state": "up"}, headers=h).status_code == 403
    assert client.delete(url(sw["id"]), headers=h).status_code == 403


def test_seeded_core_switch(client: TestClient) -> None:
    with SessionLocal(bind=get_engine()) as s:
        seed_demo(s)
    client.get("/api/canvases")
    cid = client.get("/api/canvases").json()[0]["id"]
    nodes = {n["label"]: n["id"] for n in client.get(f"/api/canvases/{cid}/nodes").json()}
    ports = client.get(f"/api/nodes/{nodes['core-sw']}/ports").json()["ports"]
    assert len(ports) == 27
    by = {p["key"]: p for p in ports}
    assert by["lan:1"]["panel_state"] == "known" and by["lan:1"]["connected"]["label"] == "patch-01"
    assert by["lan:2"]["connected"]["label"] == "nas-01"
    assert by["sfp-plus:25"]["connected"]["label"] == "edge-gw"
    assert by["lan:3"]["tagged_vlans"] == [20, 30] and by["lan:3"]["vlan_id"] == 1
    assert by["lan:5"]["panel_state"] == "unidentified"
    assert by["lan:4"]["panel_state"] == "nolink"
