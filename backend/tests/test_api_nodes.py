from fastapi.testclient import TestClient
from sqlalchemy import func, select

from gridhaven.config import get_settings
from gridhaven.db import SessionLocal, get_engine
from gridhaven.models import Link


def canvas(client: TestClient, name: str = "Lab") -> int:
    return client.post("/api/canvases", json={"name": name}).json()["id"]


def node(client: TestClient, cid: int, label: str = "n", type_: str = "vm", **kw) -> dict:
    res = client.post(f"/api/canvases/{cid}/nodes", json={"type": type_, "label": label, **kw})
    assert res.status_code == 201, res.text
    return res.json()


def test_node_crud_round_trip(client: TestClient) -> None:
    cid = canvas(client)
    res = client.post(
        f"/api/canvases/{cid}/nodes",
        json={
            "type": "server",
            "label": "pve",
            "hostname": "pve.lan",
            "ip": "10.0.0.5",
            "mac": "aa:bb:cc:dd:ee:ff",
            "notes": "hi",
            "x": 4,
            "y": 5,
            "meta": {"cores": 8},
        },
    )
    assert res.status_code == 201
    n = res.json()
    assert n["canvas_id"] == cid and n["meta"] == {"cores": 8} and n["zone_id"] is None
    assert n["created_at"] and n["updated_at"]
    nid = n["id"]

    assert client.get(f"/api/nodes/{nid}").json() == n
    assert client.get(f"/api/canvases/{cid}/nodes").json() == [n]

    res = client.patch(f"/api/nodes/{nid}", json={"label": "pve-01", "meta": {"cores": 16}})
    assert res.status_code == 200
    assert res.json()["label"] == "pve-01" and res.json()["meta"] == {"cores": 16}
    assert res.json()["hostname"] == "pve.lan" and res.json()["ip"] == "10.0.0.5"

    assert client.delete(f"/api/nodes/{nid}").status_code == 204
    assert client.get(f"/api/nodes/{nid}").status_code == 404
    assert client.patch(f"/api/nodes/{nid}", json={"label": "x"}).status_code == 404
    assert client.get("/api/canvases/999/nodes").status_code == 404


def test_mac_normalised_and_validated(client: TestClient) -> None:
    cid = canvas(client)
    n = node(client, cid, mac="de:ad:be:ef:00:01")
    assert n["mac"] == "DE:AD:BE:EF:00:01"
    res = client.patch(f"/api/nodes/{n['id']}", json={"mac": "aa:bb:cc:dd:ee:0f"})
    assert res.json()["mac"] == "AA:BB:CC:DD:EE:0F"
    assert client.patch(f"/api/nodes/{n['id']}", json={"mac": ""}).json()["mac"] == ""
    for bad in ("zz:bb:cc:dd:ee:ff", "aa-bb-cc-dd-ee-ff", "aa:bb:cc"):
        res = client.post(
            f"/api/canvases/{cid}/nodes", json={"type": "vm", "label": "a", "mac": bad}
        )
        assert res.status_code == 422, bad


def test_ip_validation(client: TestClient) -> None:
    cid = canvas(client)
    url = f"/api/canvases/{cid}/nodes"
    for bad in ("999.1.1.1", "not-an-ip", "10.0.0"):
        assert client.post(url, json={"type": "vm", "label": "a", "ip": bad}).status_code == 422
    assert node(client, cid, ip="fe80::1")["ip"] == "fe80::1"
    assert node(client, cid, ip="")["ip"] == ""
    n = node(client, cid)
    assert client.patch(f"/api/nodes/{n['id']}", json={"ip": "300.0.0.1"}).status_code == 422


def test_node_field_validation(client: TestClient) -> None:
    cid = canvas(client)
    url = f"/api/canvases/{cid}/nodes"
    assert client.post(url, json={"type": "vm", "label": ""}).status_code == 422
    assert client.post(url, json={"type": "vm", "label": "x" * 121}).status_code == 422
    assert client.post(url, json={"type": "toaster", "label": "a"}).status_code == 422
    assert client.post(url, json={"label": "a"}).status_code == 422
    n = node(client, cid)
    assert client.patch(f"/api/nodes/{n['id']}", json={"label": None}).status_code == 422


def test_zone_and_parent_must_be_on_same_canvas(client: TestClient) -> None:
    a, b = canvas(client, "A"), canvas(client, "B")
    zone_b = client.post(f"/api/canvases/{b}/zones", json={"name": "z"}).json()
    zone_a = client.post(f"/api/canvases/{a}/zones", json={"name": "z"}).json()
    node_b = node(client, b, "other")
    url = f"/api/canvases/{a}/nodes"
    assert (
        client.post(url, json={"type": "vm", "label": "x", "zone_id": zone_b["id"]}).status_code
        == 422
    )
    assert client.post(url, json={"type": "vm", "label": "x", "zone_id": 9999}).status_code == 422
    assert (
        client.post(url, json={"type": "vm", "label": "x", "parent_id": node_b["id"]}).status_code
        == 422
    )
    ok = node(client, a, "ok", zone_id=zone_a["id"])
    child = node(client, a, "child", parent_id=ok["id"])
    assert child["parent_id"] == ok["id"]

    nid = ok["id"]
    assert client.patch(f"/api/nodes/{nid}", json={"zone_id": zone_b["id"]}).status_code == 422
    assert client.patch(f"/api/nodes/{nid}", json={"parent_id": node_b["id"]}).status_code == 422
    assert client.patch(f"/api/nodes/{nid}", json={"parent_id": nid}).status_code == 422
    res = client.patch(f"/api/nodes/{nid}", json={"zone_id": None, "parent_id": child["id"]})
    assert res.status_code == 200 and res.json()["zone_id"] is None
    assert client.get(f"/api/nodes/{nid}").json()["parent_id"] == child["id"]


def test_delete_node_removes_links(client: TestClient) -> None:
    cid = canvas(client)
    a, b, c = (node(client, cid, x) for x in "abc")
    client.post(f"/api/canvases/{cid}/links", json={"source_id": a["id"], "target_id": b["id"]})
    client.post(f"/api/canvases/{cid}/links", json={"source_id": c["id"], "target_id": a["id"]})
    client.post(f"/api/canvases/{cid}/links", json={"source_id": b["id"], "target_id": c["id"]})
    assert len(client.get(f"/api/canvases/{cid}/links").json()) == 3
    assert client.delete(f"/api/nodes/{a['id']}").status_code == 204
    links = client.get(f"/api/canvases/{cid}/links").json()
    assert [(link["source_id"], link["target_id"]) for link in links] == [(b["id"], c["id"])]
    with SessionLocal(bind=get_engine(get_settings().db_url)) as s:
        assert s.scalar(select(func.count()).select_from(Link)) == 1


def test_delete_parent_keeps_children(client: TestClient) -> None:
    cid = canvas(client)
    parent = node(client, cid, "host")
    child = node(client, cid, "guest", parent_id=parent["id"])
    assert client.delete(f"/api/nodes/{parent['id']}").status_code == 204
    assert client.get(f"/api/nodes/{child['id']}").json()["parent_id"] is None


def test_node_list_filters(client: TestClient) -> None:
    cid = canvas(client)
    z1 = client.post(f"/api/canvases/{cid}/zones", json={"name": "one"}).json()["id"]
    z2 = client.post(f"/api/canvases/{cid}/zones", json={"name": "two"}).json()["id"]
    gw = node(client, cid, "Edge-GW", "router", hostname="gw.lan", ip="192.168.1.1", zone_id=z1)
    sw = node(client, cid, "core-sw", "switch", hostname="SWITCH-1", ip="192.168.1.2", zone_id=z1)
    vm = node(client, cid, "vm-docker", "vm", hostname="docker", ip="10.20.0.11", zone_id=z2)
    loose = node(client, cid, "100%_sure", "vm")
    other = canvas(client, "Other")
    node(client, other, "edge-other", "router")

    def ids(**params) -> set[int]:
        res = client.get(f"/api/canvases/{cid}/nodes", params=params)
        assert res.status_code == 200
        return {n["id"] for n in res.json()}

    assert ids() == {gw["id"], sw["id"], vm["id"], loose["id"]}
    assert ids(type="router") == {gw["id"]}
    assert ids(type="vm") == {vm["id"], loose["id"]}
    assert ids(zone_id=z1) == {gw["id"], sw["id"]}
    assert ids(zone_id=z2) == {vm["id"]}
    assert ids(q="edge") == {gw["id"]}
    assert ids(q="EDGE-gw") == {gw["id"]}
    assert ids(q="switch") == {sw["id"]}
    assert ids(q="192.168.1.") == {gw["id"], sw["id"]}
    assert ids(q="10.20") == {vm["id"]}
    assert ids(q="nomatch") == set()
    assert ids(q="%") == {loose["id"]}
    assert ids(type="vm", zone_id=z2, q="dock") == {vm["id"]}
    assert ids(type="router", q="docker") == set()
    assert client.get(f"/api/canvases/{cid}/nodes", params={"type": "bogus"}).status_code == 422
