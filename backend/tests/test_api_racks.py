from fastapi.testclient import TestClient
from test_api_cables import node

from gridhaven.db import SessionLocal, get_engine
from gridhaven.models import RackUnit

SG2428 = "tplink-tl-sg2428p"
PATCH48 = "generic-patch-48"


def canvas(client: TestClient, name: str = "Lab") -> int:
    res = client.post("/api/canvases", json={"name": name})
    assert res.status_code == 201, res.text
    return res.json()["id"]


def rack(client: TestClient, cid: int, name: str = "R1", **kw):  # type: ignore[no-untyped-def]
    return client.post("/api/racks", json={"canvas_id": cid, "name": name, **kw})


def mount(client: TestClient, rid: int, node_id: int, pos: int, **kw):  # type: ignore[no-untyped-def]
    return client.post(
        f"/api/racks/{rid}/units", json={"node_id": node_id, "position_u": pos, **kw}
    )


def setup(client: TestClient, **kw):  # type: ignore[no-untyped-def]
    cid = canvas(client)
    res = rack(client, cid, **kw)
    assert res.status_code == 201, res.text
    return cid, res.json()["id"]


def test_requires_auth(anon_client: TestClient) -> None:
    for method, path in [
        ("get", "/api/racks?canvas_id=1"),
        ("post", "/api/racks"),
        ("get", "/api/racks/1"),
        ("patch", "/api/racks/1"),
        ("delete", "/api/racks/1"),
        ("post", "/api/racks/1/units"),
        ("patch", "/api/racks/1/units/1"),
        ("delete", "/api/racks/1/units/1"),
    ]:
        assert getattr(anon_client, method)(path).status_code == 401, (method, path)


def test_rack_crud(client: TestClient) -> None:
    cid = canvas(client)
    res = rack(client, cid, "B-rack")
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["height_u"] == 42 and body["location"] == "" and body["units"] == []
    assert body["used_u"] == 0 and body["free_u"] == 42
    assert body["power_draw_w"] == 0 and body["power_over_budget"] is False
    rack(client, cid, "A-rack", height_u=12, location="Basement")
    names = [r["name"] for r in client.get(f"/api/racks?canvas_id={cid}").json()]
    assert names == ["A-rack", "B-rack"]
    assert client.get(f"/api/racks?canvas_id={canvas(client, 'Other')}").json() == []
    rid = body["id"]
    assert client.get(f"/api/racks/{rid}").json()["name"] == "B-rack"
    res = client.patch(f"/api/racks/{rid}", json={"notes": "n", "power_budget_w": 500})
    assert res.status_code == 200
    assert res.json()["notes"] == "n" and res.json()["power_budget_w"] == 500
    assert res.json()["name"] == "B-rack"
    assert client.patch(f"/api/racks/{rid}", json={"name": None}).status_code == 422
    assert client.patch(f"/api/racks/{rid}", json={"height_u": 61}).status_code == 422
    assert client.delete(f"/api/racks/{rid}").status_code == 204
    assert client.get(f"/api/racks/{rid}").status_code == 404


def test_duplicate_name_and_unknown_canvas(client: TestClient) -> None:
    cid, rid = setup(client)
    assert rack(client, cid).status_code == 409
    assert rack(client, canvas(client, "Other")).status_code == 201
    other = rack(client, cid, "R2").json()["id"]
    assert client.patch(f"/api/racks/{other}", json={"name": "R1"}).status_code == 409
    assert rack(client, 9999).status_code == 404
    assert client.post("/api/racks", json={"canvas_id": cid, "name": ""}).status_code == 422


def test_mount_explicit_height(client: TestClient) -> None:
    cid, rid = setup(client, height_u=10)
    n = node(client, cid, "srv", None, "server")
    res = mount(client, rid, n["id"], 3, height_u=2, power_draw_w=120)
    assert res.status_code == 201, res.text
    u = res.json()
    assert (u["position_u"], u["height_u"], u["top_u"], u["face"]) == (3, 2, 4, "front")
    assert u["node_label"] == "srv" and u["node_type"] == "server" and u["rack_id"] == rid
    got = client.get(f"/api/racks/{rid}").json()
    assert got["used_u"] == 2 and got["free_u"] == 8 and got["units"][0]["id"] == u["id"]


def test_mount_uses_catalog_height(client: TestClient) -> None:
    cid, rid = setup(client)
    sw = node(client, cid, "sw", SG2428)
    panel = node(client, cid, "panel", PATCH48, "service")
    assert mount(client, rid, sw["id"], 1).json()["height_u"] == 1
    assert mount(client, rid, panel["id"], 2).json()["height_u"] == 2


def test_mount_uses_custom_model_height(client: TestClient) -> None:
    cid, rid = setup(client)
    res = client.post(
        "/api/models",
        json={
            "slug": "acme-box",
            "vendor": "Acme",
            "name": "Box",
            "kind": "server",
            "height_u": 3,
            "groups": [{"id": "lan", "type": "rj45", "count": 2, "speed_mbps": 1000}],
        },
    )
    if res.status_code != 201:  # fall back to inserting the row directly
        from gridhaven.models import DeviceModel

        with SessionLocal(bind=get_engine()) as s:
            s.add(
                DeviceModel(slug="acme-box", vendor="Acme", name="Box", kind="server", height_u=3)
            )
            s.commit()
    n = node(client, cid, "box", "acme-box", "server")
    assert mount(client, rid, n["id"], 1).json()["height_u"] == 3


def test_mount_defaults_to_one_u(client: TestClient) -> None:
    cid, rid = setup(client)
    plain = node(client, cid, "plain", None, "server")
    assert mount(client, rid, plain["id"], 1).json()["height_u"] == 1
    desktop = node(client, cid, "pi", "raspberry-pi-4", "server")
    assert mount(client, rid, desktop["id"], 2).json()["height_u"] == 1  # model height 0


def test_overlap_422(client: TestClient) -> None:
    cid, rid = setup(client)
    a = node(client, cid, "a", None, "server")
    b = node(client, cid, "b", None, "server")
    assert mount(client, rid, a["id"], 5, height_u=3).status_code == 201
    for pos, h in [(5, 1), (7, 1), (3, 3), (4, 5)]:
        res = mount(client, rid, b["id"], pos, height_u=h)
        assert res.status_code == 422, (pos, h)
        assert "a" in res.json()["detail"] and "U5" in res.json()["detail"]
    assert mount(client, rid, b["id"], 8, height_u=1).status_code == 201
    c = node(client, cid, "c", None, "server")
    # the rear face does not conflict with the front
    assert mount(client, rid, c["id"], 5, height_u=3, face="rear").status_code == 201


def test_out_of_bounds_422(client: TestClient) -> None:
    cid, rid = setup(client, height_u=4)
    n = node(client, cid, "n", None, "server")
    assert mount(client, rid, n["id"], 4, height_u=2).status_code == 422
    assert mount(client, rid, n["id"], 5).status_code == 422
    assert mount(client, rid, n["id"], 0).status_code == 422
    assert mount(client, rid, n["id"], 3, height_u=2).status_code == 201


def test_node_from_other_canvas_422(client: TestClient) -> None:
    cid, rid = setup(client)
    n = node(client, canvas(client, "Other"), "far", None, "server")
    res = mount(client, rid, n["id"], 1)
    assert res.status_code == 422
    assert isinstance(res.json()["detail"], str)
    assert mount(client, rid, 9999, 1).status_code == 404


def test_double_mount_409(client: TestClient) -> None:
    cid, rid = setup(client)
    other = rack(client, cid, "R2").json()["id"]
    n = node(client, cid, "n", None, "server")
    assert mount(client, rid, n["id"], 1).status_code == 201
    assert mount(client, rid, n["id"], 5).status_code == 409
    assert mount(client, other, n["id"], 1).status_code == 409


def test_move_via_patch(client: TestClient) -> None:
    cid, rid = setup(client, height_u=10)
    a = node(client, cid, "a", None, "server")
    b = node(client, cid, "b", None, "server")
    ua = mount(client, rid, a["id"], 1, height_u=2).json()
    ub = mount(client, rid, b["id"], 5).json()
    url = f"/api/racks/{rid}/units/{ub['id']}"
    assert client.patch(url, json={"position_u": 2}).status_code == 422
    assert client.patch(url, json={"position_u": 11}).status_code == 422
    res = client.patch(url, json={"position_u": 3})
    assert res.status_code == 200 and res.json()["top_u"] == 3
    # moving onto itself is fine, and a unit does not conflict with its own old place
    own = f"/api/racks/{rid}/units/{ua['id']}"
    assert client.patch(own, json={"position_u": 1, "height_u": 2}).status_code == 200
    assert client.patch(own, json={"height_u": 3}).status_code == 422
    res = client.patch(own, json={"face": "rear", "power_draw_w": 80})
    assert res.status_code == 200 and res.json()["face"] == "rear"
    assert client.patch(own, json={"position_u": None}).status_code == 422
    assert client.patch(f"/api/racks/{rid}/units/9999", json={}).status_code == 404
    other = rack(client, cid, "R2").json()["id"]
    assert client.patch(f"/api/racks/{other}/units/{ua['id']}", json={}).status_code == 404


def test_unmount(client: TestClient) -> None:
    cid, rid = setup(client)
    n = node(client, cid, "n", None, "server")
    u = mount(client, rid, n["id"], 1).json()
    assert client.delete(f"/api/racks/{rid}/units/{u['id']}").status_code == 204
    assert client.get(f"/api/racks/{rid}").json()["units"] == []
    assert client.delete(f"/api/racks/{rid}/units/{u['id']}").status_code == 404
    assert mount(client, rid, n["id"], 1).status_code == 201


def test_shrink_below_mounted_422(client: TestClient) -> None:
    cid, rid = setup(client, height_u=10)
    n = node(client, cid, "big-server", None, "server")
    mount(client, rid, n["id"], 6, height_u=2)
    res = client.patch(f"/api/racks/{rid}", json={"height_u": 6})
    assert res.status_code == 422
    assert "big-server" in res.json()["detail"]
    assert client.patch(f"/api/racks/{rid}", json={"height_u": 7}).status_code == 200


def test_power_sum_and_budget(client: TestClient) -> None:
    cid, rid = setup(client, power_budget_w=300)
    nodes = [node(client, cid, f"n{i}", None, "server") for i in range(3)]
    mount(client, rid, nodes[0]["id"], 1, power_draw_w=100)
    mount(client, rid, nodes[1]["id"], 2, power_draw_w=150.5)
    u3 = mount(client, rid, nodes[2]["id"], 3).json()
    body = client.get(f"/api/racks/{rid}").json()
    assert body["power_draw_w"] == 250.5 and body["power_over_budget"] is False
    client.patch(f"/api/racks/{rid}/units/{u3['id']}", json={"power_draw_w": 49.5})
    body = client.get(f"/api/racks/{rid}").json()
    assert body["power_draw_w"] == 300 and body["power_over_budget"] is False
    client.patch(f"/api/racks/{rid}/units/{u3['id']}", json={"power_draw_w": 50})
    assert client.get(f"/api/racks/{rid}").json()["power_over_budget"] is True
    client.patch(f"/api/racks/{rid}", json={"power_budget_w": None})
    assert client.get(f"/api/racks/{rid}").json()["power_over_budget"] is False


def unit_count() -> int:
    with SessionLocal(bind=get_engine()) as s:
        return s.query(RackUnit).count()


def test_deleting_node_removes_unit(client: TestClient) -> None:
    cid, rid = setup(client)
    n = node(client, cid, "n", None, "server")
    mount(client, rid, n["id"], 1)
    assert client.delete(f"/api/nodes/{n['id']}").status_code == 204
    assert client.get(f"/api/racks/{rid}").json()["units"] == []
    assert unit_count() == 0


def test_deleting_rack_removes_units(client: TestClient) -> None:
    cid, rid = setup(client)
    n = node(client, cid, "n", None, "server")
    mount(client, rid, n["id"], 1)
    assert unit_count() == 1
    assert client.delete(f"/api/racks/{rid}").status_code == 204
    assert unit_count() == 0
    assert client.get(f"/api/canvases/{cid}").status_code == 200


def test_openapi_tag(client: TestClient) -> None:
    spec = client.get("/api/openapi.json").json()
    ops = [op for p, v in spec["paths"].items() if p.startswith("/api/racks") for op in v.values()]
    assert len(ops) == 8 and all(o["tags"] == ["racks"] for o in ops)
