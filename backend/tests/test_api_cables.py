from fastapi.testclient import TestClient

from gridhaven.db import SessionLocal, get_engine
from gridhaven.seed import seed_demo


def node(client: TestClient, cid: int, label: str, slug: str | None, type_: str = "switch") -> dict:
    body = {"type": type_, "label": label}
    if slug:
        body["model_slug"] = slug
    res = client.post(f"/api/canvases/{cid}/nodes", json=body)
    assert res.status_code == 201, res.text
    return res.json()


def end(n: dict, key: str, side: str = "front") -> dict:
    return {"node_id": n["id"], "port_key": key, "side": side}


def cable(client: TestClient, cid: int, a: dict, b: dict, **kw):  # type: ignore[no-untyped-def]
    return client.post(f"/api/canvases/{cid}/cables", json={"a": a, "b": b, **kw})


def lab(client: TestClient):  # type: ignore[no-untyped-def]
    cid = client.post("/api/canvases", json={"name": "Lab"}).json()["id"]
    sw = node(client, cid, "sw", "mikrotik-crs326-24g-2s")
    srv = node(client, cid, "srv", "generic-1u-server", "server")
    nas = node(client, cid, "nas", "synology-ds920", "nas")
    panel = node(client, cid, "panel", "generic-patch-24", "service")
    return cid, sw, srv, nas, panel


def links(client: TestClient, cid: int) -> list[dict]:
    return client.get(f"/api/canvases/{cid}/links").json()


def test_requires_auth(anon_client: TestClient) -> None:
    for method, path in [
        ("get", "/api/canvases/1/cables"),
        ("post", "/api/canvases/1/cables"),
        ("patch", "/api/cables/1"),
        ("delete", "/api/cables/1"),
        ("get", "/api/nodes/1/ports/lan/1/trace"),
    ]:
        assert getattr(anon_client, method)(path).status_code == 401, path


def test_create_syncs_link_and_port_view_then_delete(client: TestClient) -> None:
    cid, sw, srv, _, _ = lab(client)
    res = cable(client, cid, end(sw, "lan:1"), end(srv, "lan:1"), label="uplink")
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["a"]["node_label"] == "sw" and body["link_id"] is not None
    assert [x["id"] for x in links(client, cid)] == [body["link_id"]]
    assert client.get(f"/api/canvases/{cid}/cables").json()[0]["id"] == body["id"]

    for n, key, peer in ((sw, "lan:1", "srv"), (srv, "lan:1", "sw")):
        ports = client.get(f"/api/nodes/{n['id']}/ports").json()["ports"]
        row = next(p for p in ports if p["key"] == key)
        assert row["panel_state"] == "known" and row["connected"]["label"] == peer
        assert row["sources"][0]["source"] == "cable"

    patched = client.patch(f"/api/cables/{body['id']}", json={"label": "trunk", "color": "blue"})
    assert patched.status_code == 200 and patched.json()["color"] == "blue"
    assert links(client, cid)[0]["label"] == "trunk"

    assert client.delete(f"/api/cables/{body['id']}").status_code == 204
    assert links(client, cid) == []
    assert client.delete(f"/api/cables/{body['id']}").status_code == 404


def test_validation(client: TestClient) -> None:
    cid, sw, srv, _, panel = lab(client)
    other = client.post("/api/canvases", json={"name": "Other"}).json()["id"]
    foreign = node(client, other, "x", "generic-1u-server", "server")
    bare = node(client, cid, "bare", None, "vm")
    assert cable(client, cid, end(sw, "lan:1"), end(srv, "lan:1")).status_code == 201
    assert cable(client, cid, end(sw, "lan:1"), end(srv, "lan:2")).status_code == 409
    assert cable(client, cid, end(sw, "lan:2"), end(srv, "lan:1")).status_code == 409
    assert cable(client, cid, end(sw, "lan:2"), end(srv, "lan:99")).status_code == 422
    assert cable(client, cid, end(sw, "lan:2"), end(foreign, "lan:1")).status_code == 422
    assert cable(client, cid, end(sw, "lan:2", "rear"), end(srv, "lan:2")).status_code == 422
    assert cable(client, cid, end(sw, "lan:2"), end(sw, "lan:2")).status_code == 422
    res = cable(client, cid, end(sw, "lan:2"), end(bare, "lan:1"))
    assert res.status_code == 422 and "no device model" in res.json()["detail"]
    ok = cable(client, cid, end(sw, "lan:2"), end(panel, "ports:2", "rear"))
    assert ok.status_code == 201 and ok.json()["link_id"] is None
    assert client.post("/api/canvases/999/cables", json={}).status_code in (404, 422)


def test_trace_through_panel(client: TestClient) -> None:
    cid, sw, _, nas, panel = lab(client)
    assert cable(client, cid, end(sw, "lan:3"), end(panel, "ports:5")).status_code == 201
    t = client.get(f"/api/nodes/{sw['id']}/ports/lan/3/trace").json()
    assert t["complete"] is False and len(t["hops"]) == 3
    assert links(client, cid) == []

    back = cable(client, cid, end(panel, "ports:5", "rear"), end(nas, "lan:1"))
    assert back.status_code == 201
    t = client.get(f"/api/nodes/{sw['id']}/ports/lan/3/trace").json()
    assert t["complete"] is True and len(t["hops"]) == 4
    assert [(h["node_label"], h["side"]) for h in t["hops"]] == [
        ("sw", "front"),
        ("panel", "front"),
        ("panel", "rear"),
        ("nas", "front"),
    ]
    ls = links(client, cid)
    assert len(ls) == 1
    assert {ls[0]["source_id"], ls[0]["target_id"]} == {sw["id"], nas["id"]}
    assert ls[0]["label"] == "via panel"
    # the reverse trace reaches the same switch
    r = client.get(f"/api/nodes/{nas['id']}/ports/lan/1/trace").json()
    assert r["complete"] is True and r["hops"][-1]["node_id"] == sw["id"]

    assert client.delete(f"/api/cables/{back.json()['id']}").status_code == 204
    assert links(client, cid) == []
    t = client.get(f"/api/nodes/{sw['id']}/ports/lan/3/trace").json()
    assert t["complete"] is False


def test_trace_uncabled_port(client: TestClient) -> None:
    cid, sw, *_ = lab(client)
    t = client.get(f"/api/nodes/{sw['id']}/ports/lan/9/trace").json()
    assert t["complete"] is False and len(t["hops"]) == 1 and t["cable_ids"] == []
    assert client.get("/api/nodes/9999/ports/lan/1/trace").status_code == 404


def test_seeded_cables(client: TestClient) -> None:
    with SessionLocal(bind=get_engine()) as s:
        seed_demo(s)
    cid = client.get("/api/canvases").json()[0]["id"]
    cables = client.get(f"/api/canvases/{cid}/cables").json()
    assert len(cables) >= 3
    nodes = {n["label"]: n["id"] for n in client.get(f"/api/canvases/{cid}/nodes").json()}
    t = client.get(f"/api/nodes/{nodes['core-sw']}/ports/lan/1/trace").json()
    assert t["complete"] is True
    assert [h["node_label"] for h in t["hops"]] == ["core-sw", "patch-01", "patch-01", "pve-01"]
