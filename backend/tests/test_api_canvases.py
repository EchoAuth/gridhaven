from fastapi.testclient import TestClient
from sqlalchemy import func, select

from gridhaven.config import get_settings
from gridhaven.db import SessionLocal, get_engine
from gridhaven.models import Canvas, Link, Node, Zone
from gridhaven.seed import seed_demo


def make_canvas(client: TestClient, name: str = "Lab", **kw) -> dict:
    res = client.post("/api/canvases", json={"name": name, **kw})
    assert res.status_code == 201, res.text
    return res.json()


def count(model: type) -> int:
    with SessionLocal(bind=get_engine(get_settings().db_url)) as s:
        return s.scalar(select(func.count()).select_from(model))


def test_canvas_crud_round_trip(client: TestClient) -> None:
    created = make_canvas(client, description="d")
    assert created["name"] == "Lab" and created["description"] == "d"
    assert created["node_count"] == 0 and created["link_count"] == 0
    assert created["viewport"] == {"x": 0, "y": 0, "zoom": 1}
    assert created["created_at"] and created["is_default"] is False
    cid = created["id"]

    detail = client.get(f"/api/canvases/{cid}").json()
    assert detail["zones"] == [] and detail["nodes"] == [] and detail["links"] == []

    res = client.patch(f"/api/canvases/{cid}", json={"description": "new"})
    assert res.status_code == 200
    assert res.json()["description"] == "new" and res.json()["name"] == "Lab"

    assert client.delete(f"/api/canvases/{cid}").status_code == 204
    res = client.get(f"/api/canvases/{cid}")
    assert res.status_code == 404 and res.json() == {"detail": f"Canvas {cid} not found"}
    assert client.patch(f"/api/canvases/{cid}", json={"name": "x"}).status_code == 404
    assert client.delete(f"/api/canvases/{cid}").status_code == 404


def test_canvas_validation(client: TestClient) -> None:
    assert client.post("/api/canvases", json={"name": ""}).status_code == 422
    assert client.post("/api/canvases", json={"name": "x" * 81}).status_code == 422
    cid = make_canvas(client)["id"]
    assert client.patch(f"/api/canvases/{cid}", json={"name": None}).status_code == 422


def test_duplicate_name_conflicts(client: TestClient) -> None:
    make_canvas(client, "A")
    b = make_canvas(client, "B")
    res = client.post("/api/canvases", json={"name": "A"})
    assert res.status_code == 409 and "detail" in res.json()
    res = client.patch(f"/api/canvases/{b['id']}", json={"name": "A"})
    assert res.status_code == 409
    assert client.get(f"/api/canvases/{b['id']}").json()["name"] == "B"
    assert len(client.get("/api/canvases").json()) == 2


def test_default_flag_moves(client: TestClient) -> None:
    a = make_canvas(client, "A", is_default=True)
    b = make_canvas(client, "B")
    c = make_canvas(client, "C", is_default=True)
    flags = {x["name"]: x["is_default"] for x in client.get("/api/canvases").json()}
    assert flags == {"A": False, "B": False, "C": True}
    client.patch(f"/api/canvases/{b['id']}", json={"is_default": True})
    flags = {x["name"]: x["is_default"] for x in client.get("/api/canvases").json()}
    assert flags == {"A": False, "B": True, "C": False}
    assert a["id"] != c["id"]


def test_list_order_and_counts(client: TestClient) -> None:
    make_canvas(client, "Zed")
    make_canvas(client, "Alpha")
    d = make_canvas(client, "Mid", is_default=True)
    n1 = client.post(f"/api/canvases/{d['id']}/nodes", json={"type": "vm", "label": "a"}).json()
    n2 = client.post(f"/api/canvases/{d['id']}/nodes", json={"type": "vm", "label": "b"}).json()
    client.post(
        f"/api/canvases/{d['id']}/links", json={"source_id": n1["id"], "target_id": n2["id"]}
    )
    rows = client.get("/api/canvases").json()
    assert [r["name"] for r in rows] == ["Mid", "Alpha", "Zed"]
    assert (rows[0]["node_count"], rows[0]["link_count"]) == (2, 1)
    assert (rows[1]["node_count"], rows[1]["link_count"]) == (0, 0)
    assert (
        client.patch(f"/api/canvases/{d['id']}", json={"description": "x"}).json()["node_count"]
        == 2
    )


def test_delete_canvas_cascades(client: TestClient) -> None:
    cid = make_canvas(client)["id"]
    other = make_canvas(client, "Other")["id"]
    z = client.post(f"/api/canvases/{cid}/zones", json={"name": "z"}).json()
    n1 = client.post(
        f"/api/canvases/{cid}/nodes", json={"type": "vm", "label": "a", "zone_id": z["id"]}
    ).json()
    n2 = client.post(f"/api/canvases/{cid}/nodes", json={"type": "vm", "label": "b"}).json()
    client.post(f"/api/canvases/{cid}/links", json={"source_id": n1["id"], "target_id": n2["id"]})
    client.post(f"/api/canvases/{other}/nodes", json={"type": "vm", "label": "keep"})
    assert (count(Zone), count(Node), count(Link)) == (1, 3, 1)
    assert client.delete(f"/api/canvases/{cid}").status_code == 204
    assert (count(Zone), count(Node), count(Link)) == (0, 1, 0)
    assert count(Canvas) == 1


def test_layout_round_trip(client: TestClient) -> None:
    cid = make_canvas(client)["id"]
    z = client.post(f"/api/canvases/{cid}/zones", json={"name": "z"}).json()
    n = client.post(f"/api/canvases/{cid}/nodes", json={"type": "vm", "label": "a"}).json()
    default = client.get(f"/api/canvases/{cid}/layout").json()
    assert default["viewport"] == {"x": 0, "y": 0, "zoom": 1}
    assert default["nodes"] == [{"id": n["id"], "x": 0, "y": 0, "zone_id": None}]

    layout = {
        "viewport": {"x": -120.5, "y": 30, "zoom": 1.75},
        "nodes": [{"id": n["id"], "x": 11.5, "y": 22.25, "zone_id": None}],
        "zones": [{"id": z["id"], "x": 5, "y": 6, "width": 700, "height": 450, "collapsed": False}],
    }
    res = client.put(f"/api/canvases/{cid}/layout", json=layout)
    assert res.status_code == 200 and res.json() == layout
    assert client.get(f"/api/canvases/{cid}/layout").json() == layout
    assert client.get(f"/api/nodes/{n['id']}").json()["x"] == 11.5
    assert client.get(f"/api/canvases/{cid}").json()["viewport"]["zoom"] == 1.75


def test_layout_omitted_items_untouched(client: TestClient) -> None:
    cid = make_canvas(client)["id"]
    a = client.post(
        f"/api/canvases/{cid}/nodes", json={"type": "vm", "label": "a", "x": 1, "y": 2}
    ).json()
    b = client.post(
        f"/api/canvases/{cid}/nodes", json={"type": "vm", "label": "b", "x": 3, "y": 4}
    ).json()
    layout = {"viewport": {"x": 0, "y": 0, "zoom": 1}, "nodes": [{"id": a["id"], "x": 9, "y": 9}]}
    res = client.put(f"/api/canvases/{cid}/layout", json=layout)
    pos = {n["id"]: (n["x"], n["y"]) for n in res.json()["nodes"]}
    assert pos == {a["id"]: (9, 9), b["id"]: (3, 4)}


def test_layout_foreign_ids_are_atomic(client: TestClient) -> None:
    cid = make_canvas(client)["id"]
    other = make_canvas(client, "Other")["id"]
    mine = client.post(
        f"/api/canvases/{cid}/nodes", json={"type": "vm", "label": "a", "x": 1, "y": 1}
    ).json()
    foreign = client.post(f"/api/canvases/{other}/nodes", json={"type": "vm", "label": "f"}).json()
    zone = client.post(f"/api/canvases/{cid}/zones", json={"name": "z"}).json()
    before = client.get(f"/api/canvases/{cid}/layout").json()
    body = {
        "viewport": {"x": 50, "y": 50, "zoom": 3},
        "nodes": [{"id": mine["id"], "x": 99, "y": 99}, {"id": foreign["id"], "x": 7, "y": 7}],
        "zones": [{"id": zone["id"], "x": 1, "y": 1, "width": 10, "height": 10}],
    }
    assert client.put(f"/api/canvases/{cid}/layout", json=body).status_code == 422
    assert client.get(f"/api/canvases/{cid}/layout").json() == before
    assert client.get(f"/api/nodes/{foreign['id']}").json()["x"] == 0
    body["nodes"] = []
    body["zones"].append({"id": 9999, "x": 0, "y": 0, "width": 1, "height": 1})
    assert client.put(f"/api/canvases/{cid}/layout", json=body).status_code == 422
    assert client.get(f"/api/canvases/{cid}/layout").json() == before
    assert client.put("/api/canvases/9999/layout", json=before).status_code == 404


def _zone_fixture(client: TestClient) -> tuple[int, int, int]:
    cid = make_canvas(client)["id"]
    z = client.post(f"/api/canvases/{cid}/zones", json={"name": "z"}).json()
    n = client.post(f"/api/canvases/{cid}/nodes", json={"type": "vm", "label": "a"}).json()
    return cid, z["id"], n["id"]


def _put(client: TestClient, cid: int, node: dict):  # type: ignore[no-untyped-def]
    body = {"viewport": {"x": 0, "y": 0, "zoom": 1}, "nodes": [node]}
    return client.put(f"/api/canvases/{cid}/layout", json=body)


def test_layout_zone_id_moves_node_into_zone(client: TestClient) -> None:
    cid, zid, nid = _zone_fixture(client)
    res = _put(client, cid, {"id": nid, "x": 1, "y": 2, "zone_id": zid})
    assert res.status_code == 200
    assert res.json()["nodes"] == [{"id": nid, "x": 1, "y": 2, "zone_id": zid}]
    assert client.get(f"/api/canvases/{cid}/layout").json()["nodes"][0]["zone_id"] == zid
    assert client.get(f"/api/nodes/{nid}").json()["zone_id"] == zid


def test_layout_explicit_null_clears_zone(client: TestClient) -> None:
    cid, zid, nid = _zone_fixture(client)
    _put(client, cid, {"id": nid, "x": 0, "y": 0, "zone_id": zid})
    res = _put(client, cid, {"id": nid, "x": 0, "y": 0, "zone_id": None})
    assert res.status_code == 200
    assert client.get(f"/api/nodes/{nid}").json()["zone_id"] is None


def test_layout_omitted_zone_id_unchanged(client: TestClient) -> None:
    cid, zid, nid = _zone_fixture(client)
    _put(client, cid, {"id": nid, "x": 0, "y": 0, "zone_id": zid})
    res = _put(client, cid, {"id": nid, "x": 5, "y": 5})
    assert res.status_code == 200
    assert client.get(f"/api/nodes/{nid}").json()["zone_id"] == zid


def test_layout_foreign_zone_rejected(client: TestClient) -> None:
    cid, _, nid = _zone_fixture(client)
    other = make_canvas(client, "Other")["id"]
    foreign = client.post(f"/api/canvases/{other}/zones", json={"name": "f"}).json()["id"]
    before = client.get(f"/api/canvases/{cid}/layout").json()
    res = _put(client, cid, {"id": nid, "x": 9, "y": 9, "zone_id": foreign})
    assert res.status_code == 422
    assert f"unknown zone ids for this canvas: [{foreign}]" in str(res.json())
    assert client.get(f"/api/canvases/{cid}/layout").json() == before


def test_seeded_canvas_detail(client: TestClient) -> None:
    with SessionLocal(bind=get_engine(get_settings().db_url)) as s:
        assert seed_demo(s)
        cid = s.scalar(select(Canvas.id))
    detail = client.get(f"/api/canvases/{cid}").json()
    assert detail["name"] == "Home lab" and detail["is_default"] is True
    assert len(detail["nodes"]) == 11 and len(detail["zones"]) == 3
    assert len(detail["links"]) == 11
    assert detail["node_count"] == 11 and detail["link_count"] == 11
    pve = next(n for n in detail["nodes"] if n["label"] == "pve-01")
    assert pve["meta"] == {
        "cpu_cores": 8,
        "ram_gb": 64,
        "services": [{"name": "SSH", "port": 22}, {"name": "Proxmox", "port": 8006}],
    }
    assert pve["mac"] == "52:54:00:00:20:10"


def test_openapi_lists_tags_and_paths(client: TestClient) -> None:
    spec = client.get("/api/openapi.json").json()
    tags = {t["name"]: t["description"] for t in spec["tags"]}
    assert set(tags) == {
        "alerts",
        "auth",
        "canvases",
        "zones",
        "nodes",
        "pages",
        "floor-plans",
        "hardware",
        "media",
        "links",
        "models",
        "ports",
        "racks",
        "ip",
        "snmp",
        "checks",
        "events",
        "discovery",
        "imports",
        "tokens",
        "agents",
        "share",
        "services",
        "settings",
        "system",
    }
    assert all(tags.values())
    expected = {
        "/api/health": {"get"},
        "/api/meta": {"get"},
        "/api/canvases": {"get", "post"},
        "/api/canvases/{canvas_id}": {"get", "patch", "delete"},
        "/api/canvases/{canvas_id}/layout": {"get", "put"},
        "/api/canvases/{canvas_id}/zones": {"get", "post"},
        "/api/zones/{zone_id}": {"get", "patch", "delete"},
        "/api/canvases/{canvas_id}/nodes": {"get", "post"},
        "/api/nodes/{node_id}": {"get", "patch", "delete"},
        "/api/canvases/{canvas_id}/links": {"get", "post"},
        "/api/links/{link_id}": {"get", "patch", "delete"},
        "/api/floor-plans": {"get", "post"},
        "/api/floor-plans/{plan_id}": {"get", "patch", "delete"},
        "/api/floor-plans/{plan_id}/image": {"get", "put", "delete"},
        "/api/floor-plans/{plan_id}/pins": {"post"},
        "/api/floor-pins/{pin_id}": {"patch", "delete"},
    }
    for path, methods in expected.items():
        assert methods <= set(spec["paths"][path]), path
    assert spec["paths"]["/api/health"]["get"]["tags"] == ["system"]
    assert spec["paths"]["/api/meta"]["get"]["tags"] == ["system"]
    assert spec["paths"]["/api/nodes/{node_id}"]["get"]["tags"] == ["nodes"]


def _export_fixture(client: TestClient) -> tuple[int, int, dict]:
    cid = make_canvas(client, name="Home Lab")["id"]
    n = client.post(
        f"/api/canvases/{cid}/nodes", json={"type": "vm", "label": "a", "x": 5, "y": 6}
    ).json()
    res = client.get(f"/api/canvases/{cid}/layout/export")
    assert res.status_code == 200
    return cid, n["id"], res.json()


def test_layout_export_shape_and_header(client: TestClient) -> None:
    cid = make_canvas(client, name="Home Lab!")["id"]
    res = client.get(f"/api/canvases/{cid}/layout/export")
    assert res.status_code == 200
    assert res.headers["content-disposition"] == (
        'attachment; filename="gridhaven-home-lab-layout.json"'
    )
    body = res.json()
    assert body["format"] == "gridhaven.layout" and body["version"] == 1
    assert body["canvas_id"] == cid and body["canvas_name"] == "Home Lab!"
    assert body["exported_at"].endswith(("Z", "+00:00"))
    assert body["layout"] == client.get(f"/api/canvases/{cid}/layout").json()


def test_layout_export_then_import_restores_positions(client: TestClient) -> None:
    cid, nid, exported = _export_fixture(client)
    moved = {**exported["layout"], "nodes": [{"id": nid, "x": 500, "y": 600}]}
    assert client.put(f"/api/canvases/{cid}/layout", json=moved).status_code == 200
    res = client.post(f"/api/canvases/{cid}/layout/import", json=exported)
    assert res.status_code == 200
    assert res.json() == exported["layout"]
    node = res.json()["nodes"][0]
    assert (node["x"], node["y"]) == (5, 6)


def test_layout_import_rejects_bad_file(client: TestClient) -> None:
    cid, nid, exported = _export_fixture(client)
    url = f"/api/canvases/{cid}/layout/import"
    assert client.post(url, json={**exported, "format": "other"}).status_code == 422
    assert client.post(url, json={**exported, "version": 2}).status_code == 422
    res = client.post(url, json={**exported, "canvas_id": cid + 1})
    assert res.status_code == 422
    assert res.json()["detail"] == f"layout was exported from canvas {cid + 1}, not {cid}"
    bad = {**exported, "layout": {**exported["layout"], "nodes": [{"id": 9999, "x": 1, "y": 1}]}}
    res = client.post(url, json=bad)
    assert res.status_code == 422 and "unknown node ids" in res.json()["detail"]


def test_layout_export_import_unknown_canvas(client: TestClient) -> None:
    _, _, exported = _export_fixture(client)
    assert client.get("/api/canvases/9999/layout/export").status_code == 404
    assert client.post("/api/canvases/9999/layout/import", json=exported).status_code == 404


def test_put_layout_flips_layout_saved(client: TestClient) -> None:
    cid = make_canvas(client)["id"]
    assert client.get(f"/api/canvases/{cid}").json()["layout_saved"] is False
    body = {"viewport": {"x": 0, "y": 0, "zoom": 1}}
    assert client.put(f"/api/canvases/{cid}/layout", json=body).status_code == 200
    assert client.get(f"/api/canvases/{cid}").json()["layout_saved"] is True


def test_layout_import_flips_layout_saved(client: TestClient) -> None:
    cid = make_canvas(client)["id"]
    exported = client.get(f"/api/canvases/{cid}/layout/export").json()
    assert client.get(f"/api/canvases/{cid}").json()["layout_saved"] is False
    assert client.post(f"/api/canvases/{cid}/layout/import", json=exported).status_code == 200
    assert client.get(f"/api/canvases/{cid}").json()["layout_saved"] is True
