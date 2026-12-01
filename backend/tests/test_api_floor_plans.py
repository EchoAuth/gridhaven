import struct
import zlib
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from test_api_cables import node
from test_api_checks import add
from test_api_racks import canvas, rack

from gridhaven.config import get_settings
from gridhaven.db import SessionLocal, get_engine
from gridhaven.models import Check, CheckState


def png(width: int = 40, height: int = 30) -> bytes:
    def chunk(kind: bytes, data: bytes) -> bytes:
        body = kind + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body))

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    raw = b"".join(b"\x00" + b"\x00\x00\x00" * width for _ in range(height))
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(raw))
        + chunk(b"IEND", b"")
    )


def jpeg(width: int = 64, height: int = 48) -> bytes:
    app0 = b"\xff\xe0" + struct.pack(">H", 16) + b"JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00"
    sof = b"\xff\xc0" + struct.pack(">HBHHB", 11, 8, height, width, 1) + b"\x01\x11\x00"
    return b"\xff\xd8" + app0 + sof + b"\xff\xd9"


SVG = (
    b'<svg xmlns="http://www.w3.org/2000/svg" width="200px" height="100">'
    b'<rect width="5" height="5"/></svg>'
)
EVIL_SVG = (
    b'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" '
    b'viewBox="0 0 800 600" onload="alert(1)">'
    b"<script>alert(1)</script>"
    b"<foreignObject><div>x</div></foreignObject>"
    b'<a href="javascript:alert(1)"><rect id="r" onclick="x()" width="5" height="5"/></a>'
    b'<use xlink:href="#r"/>'
    b'<image href="data:image/png;base64,AAAA"/>'
    b"</svg>"
)


def plan(client: TestClient, cid: int, name: str = "Ground floor", **kw):  # type: ignore[no-untyped-def]
    return client.post("/api/floor-plans", json={"canvas_id": cid, "name": name, **kw})


def setup(client: TestClient) -> tuple[int, int]:
    cid = canvas(client)
    res = plan(client, cid)
    assert res.status_code == 201, res.text
    return cid, res.json()["id"]


def put(client: TestClient, pid: int, data: bytes, mime: str):  # type: ignore[no-untyped-def]
    return client.put(f"/api/floor-plans/{pid}/image", content=data, headers={"Content-Type": mime})


def files() -> list[Path]:
    folder = get_settings().data_dir / "floor-plans"
    return sorted(folder.glob("*")) if folder.exists() else []


def pin(client: TestClient, pid: int, **kw):  # type: ignore[no-untyped-def]
    return client.post(f"/api/floor-plans/{pid}/pins", json={"x": 0.5, "y": 0.25} | kw)


def test_requires_auth(anon_client: TestClient) -> None:
    for method, path in [
        ("get", "/api/floor-plans?canvas_id=1"),
        ("post", "/api/floor-plans"),
        ("get", "/api/floor-plans/1"),
        ("patch", "/api/floor-plans/1"),
        ("delete", "/api/floor-plans/1"),
        ("put", "/api/floor-plans/1/image"),
        ("get", "/api/floor-plans/1/image"),
        ("delete", "/api/floor-plans/1/image"),
        ("post", "/api/floor-plans/1/pins"),
        ("patch", "/api/floor-pins/1"),
        ("delete", "/api/floor-pins/1"),
    ]:
        assert getattr(anon_client, method)(path).status_code == 401, (method, path)


def test_plan_crud(client: TestClient) -> None:
    cid = canvas(client)
    res = plan(client, cid, "B-floor")
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["notes"] == "" and body["pins"] == [] and body["has_image"] is False
    assert body["image_url"] is None and body["image_mime"] is None
    plan(client, cid, "A-floor", notes="n")
    names = [p["name"] for p in client.get(f"/api/floor-plans?canvas_id={cid}").json()]
    assert names == ["A-floor", "B-floor"]
    assert client.get(f"/api/floor-plans?canvas_id={canvas(client, 'Other')}").json() == []
    pid = body["id"]
    assert client.get(f"/api/floor-plans/{pid}").json()["name"] == "B-floor"
    res = client.patch(f"/api/floor-plans/{pid}", json={"notes": "second floor"})
    assert res.status_code == 200 and res.json()["notes"] == "second floor"
    assert res.json()["name"] == "B-floor"
    assert client.patch(f"/api/floor-plans/{pid}", json={"name": None}).status_code == 422
    assert client.delete(f"/api/floor-plans/{pid}").status_code == 204
    assert client.get(f"/api/floor-plans/{pid}").status_code == 404


def test_duplicate_name_and_unknown_canvas(client: TestClient) -> None:
    cid, _ = setup(client)
    assert plan(client, cid).status_code == 409
    assert plan(client, canvas(client, "Other")).status_code == 201
    other = plan(client, cid, "Roof").json()["id"]
    assert (
        client.patch(f"/api/floor-plans/{other}", json={"name": "Ground floor"}).status_code == 409
    )
    assert plan(client, 9999).status_code == 422
    assert client.post("/api/floor-plans", json={"canvas_id": cid, "name": ""}).status_code == 422


def test_png_upload(client: TestClient) -> None:
    _, pid = setup(client)
    res = put(client, pid, png(40, 30), "image/png")
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["has_image"] is True and body["image_mime"] == "image/png"
    assert (body["image_width"], body["image_height"]) == (40, 30)
    assert body["image_url"].startswith(f"/api/floor-plans/{pid}/image?v=")
    got = client.get(f"/api/floor-plans/{pid}/image")
    assert got.status_code == 200 and got.content == png(40, 30)
    assert got.headers["content-type"] == "image/png"
    assert got.headers["x-content-type-options"] == "nosniff"
    assert "content-security-policy" not in got.headers
    assert len(files()) == 1 and files()[0].name.startswith(f"{pid}-")
    assert files()[0].suffix == ".png"


def test_jpeg_upload(client: TestClient) -> None:
    _, pid = setup(client)
    res = put(client, pid, jpeg(64, 48), "image/jpeg")
    assert res.status_code == 200, res.text
    assert (res.json()["image_width"], res.json()["image_height"]) == (64, 48)
    assert files()[0].suffix == ".jpg"


def test_wrong_type_and_magic(client: TestClient) -> None:
    _, pid = setup(client)
    assert put(client, pid, jpeg(), "image/png").status_code == 415
    assert put(client, pid, png(), "image/jpeg").status_code == 415
    assert put(client, pid, png(), "image/gif").status_code == 415
    assert put(client, pid, b"<html></html>", "image/svg+xml").status_code == 415
    assert put(client, 9999, png(), "image/png").status_code == 404
    assert files() == []


def test_oversize(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _, pid = setup(client)
    monkeypatch.setenv("GRIDHAVEN_FLOOR_PLAN_MAX_BYTES", "20")
    get_settings.cache_clear()
    assert put(client, pid, png(40, 30), "image/png").status_code == 413
    assert files() == []
    monkeypatch.setenv("GRIDHAVEN_FLOOR_PLAN_MAX_BYTES", "100000")
    get_settings.cache_clear()
    assert put(client, pid, png(40, 30), "image/png").status_code == 200


def test_svg_dimensions(client: TestClient) -> None:
    _, pid = setup(client)
    body = put(client, pid, SVG, "image/svg+xml").json()
    assert (body["image_width"], body["image_height"]) == (200, 100)
    body = put(
        client,
        pid,
        b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"/>',
        "image/svg+xml",
    ).json()
    assert (body["image_width"], body["image_height"]) == (800, 600)
    body = put(client, pid, b'<svg xmlns="http://www.w3.org/2000/svg"/>', "image/svg+xml").json()
    assert body["image_width"] is None and body["image_height"] is None


def test_svg_sanitised_and_headers(client: TestClient) -> None:
    _, pid = setup(client)
    res = put(client, pid, EVIL_SVG, "image/svg+xml")
    assert res.status_code == 200, res.text
    assert (res.json()["image_width"], res.json()["image_height"]) == (800, 600)
    got = client.get(f"/api/floor-plans/{pid}/image")
    text = got.text.lower()
    for bad in ("script", "foreignobject", "onload", "onclick", "javascript"):
        assert bad not in text, bad
    assert 'href="#r"' in text and "data:image/png;base64,aaaa" in text
    assert "<rect" in text
    assert got.headers["content-type"].startswith("image/svg+xml")
    assert got.headers["x-content-type-options"] == "nosniff"
    assert got.headers["content-security-policy"] == "default-src 'none'; style-src 'unsafe-inline'"


def test_svg_doctype_rejected(client: TestClient) -> None:
    _, pid = setup(client)
    doctype = b'<!DOCTYPE svg [<!ENTITY x "y">]><svg xmlns="http://www.w3.org/2000/svg"/>'
    assert put(client, pid, doctype, "image/svg+xml").status_code == 415
    entity = b'<!ENTITY x "y"><svg xmlns="http://www.w3.org/2000/svg"/>'
    assert put(client, pid, entity, "image/svg+xml").status_code == 415
    assert put(client, pid, b"<html/>", "image/svg+xml").status_code == 415
    assert (
        put(client, pid, b'<svg xmlns="http://www.w3.org/2000/svg">', "image/svg+xml").status_code
        == 415
    )
    assert files() == []


def test_image_missing_404(client: TestClient) -> None:
    _, pid = setup(client)
    assert client.get(f"/api/floor-plans/{pid}/image").status_code == 404


def test_replace_and_delete_remove_files(client: TestClient) -> None:
    _, pid = setup(client)
    put(client, pid, png(), "image/png")
    first = files()
    assert len(first) == 1
    put(client, pid, jpeg(), "image/jpeg")
    second = files()
    assert len(second) == 1 and second != first and not first[0].exists()
    assert client.delete(f"/api/floor-plans/{pid}/image").status_code == 204
    assert files() == []
    body = client.get(f"/api/floor-plans/{pid}").json()
    assert body["has_image"] is False and body["image_url"] is None
    assert body["image_width"] is None
    put(client, pid, png(), "image/png")
    assert len(files()) == 1
    assert client.delete(f"/api/floor-plans/{pid}").status_code == 204
    assert files() == []


def test_pins_for_node_and_rack(client: TestClient) -> None:
    cid, pid = setup(client)
    n = node(client, cid, "core-sw", None)
    rid = rack(client, cid, "R1").json()["id"]
    res = pin(client, pid, node_id=n["id"], label="Closet")
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["target_type"] == "node" and body["target_label"] == "core-sw"
    assert body["node_type"] == "switch" and body["status"] is None
    assert body["rack_id"] is None and body["label"] == "Closet"
    res = pin(client, pid, rack_id=rid, x=1, y=0)
    assert res.status_code == 201, res.text
    assert res.json()["target_type"] == "rack" and res.json()["target_label"] == "R1"
    assert res.json()["node_type"] is None and res.json()["status"] is None
    pins = client.get(f"/api/floor-plans/{pid}").json()["pins"]
    assert [p["target_type"] for p in pins] == ["node", "rack"]
    pin_id = pins[0]["id"]
    res = client.patch(f"/api/floor-pins/{pin_id}", json={"x": 0.1, "label": "Rack room"})
    assert res.status_code == 200 and res.json()["x"] == 0.1 and res.json()["y"] == 0.25
    assert res.json()["label"] == "Rack room"
    assert client.patch(f"/api/floor-pins/{pin_id}", json={"y": 2}).status_code == 422
    assert client.patch(f"/api/floor-pins/{pin_id}", json={"x": None}).status_code == 422
    assert client.patch("/api/floor-pins/9999", json={"x": 0.1}).status_code == 404
    assert client.delete(f"/api/floor-pins/{pin_id}").status_code == 204
    assert client.delete(f"/api/floor-pins/{pin_id}").status_code == 404
    assert len(client.get(f"/api/floor-plans/{pid}").json()["pins"]) == 1


def test_pin_validation(client: TestClient) -> None:
    cid, pid = setup(client)
    n = node(client, cid, "a", None)
    rid = rack(client, cid, "R1").json()["id"]
    assert pin(client, pid).status_code == 422
    assert pin(client, pid, node_id=n["id"], rack_id=rid).status_code == 422
    assert pin(client, pid, node_id=n["id"], x=1.5).status_code == 422
    assert pin(client, pid, node_id=n["id"], y=-0.1).status_code == 422
    other = canvas(client, "Other")
    foreign_node = node(client, other, "b", None)
    foreign_rack = rack(client, other, "R9").json()["id"]
    assert pin(client, pid, node_id=foreign_node["id"]).status_code == 422
    assert pin(client, pid, rack_id=foreign_rack).status_code == 422
    assert pin(client, pid, node_id=9999).status_code == 404
    assert pin(client, 9999, node_id=n["id"]).status_code == 404


def test_duplicate_pin(client: TestClient) -> None:
    cid, pid = setup(client)
    n = node(client, cid, "a", None)
    rid = rack(client, cid, "R1").json()["id"]
    assert pin(client, pid, node_id=n["id"]).status_code == 201
    assert pin(client, pid, node_id=n["id"]).status_code == 409
    assert pin(client, pid, rack_id=rid).status_code == 201
    assert pin(client, pid, rack_id=rid).status_code == 409
    second = plan(client, cid, "Roof").json()["id"]
    assert pin(client, second, node_id=n["id"]).status_code == 201


def test_deleting_node_and_rack_cascades_pins(client: TestClient) -> None:
    cid, pid = setup(client)
    n = node(client, cid, "a", None)
    rid = rack(client, cid, "R1").json()["id"]
    pin(client, pid, node_id=n["id"])
    pin(client, pid, rack_id=rid)
    assert client.delete(f"/api/nodes/{n['id']}").status_code == 204
    assert [p["target_type"] for p in client.get(f"/api/floor-plans/{pid}").json()["pins"]] == [
        "rack"
    ]
    assert client.delete(f"/api/racks/{rid}").status_code == 204
    assert client.get(f"/api/floor-plans/{pid}").json()["pins"] == []


def test_pin_status_reflects_checks(client: TestClient) -> None:
    cid, pid = setup(client)
    n = node(client, cid, "a", None)["id"]
    a, b = add(client, n), add(client, n)
    pin(client, pid, node_id=n)

    def states(*values: CheckState) -> None:
        with SessionLocal(bind=get_engine()) as s:
            for check_id, value in zip((a["id"], b["id"]), values, strict=True):
                s.get(Check, check_id).last_state = value
            s.commit()

    def status() -> str | None:
        return client.get(f"/api/floor-plans/{pid}").json()["pins"][0]["status"]

    assert status() == "unknown"
    states(CheckState.up, CheckState.up)
    assert status() == "up"
    states(CheckState.up, CheckState.down)
    assert status() == "down"
    patched = client.patch(
        f"/api/floor-pins/{client.get(f'/api/floor-plans/{pid}').json()['pins'][0]['id']}",
        json={"label": "x"},
    )
    assert patched.json()["status"] == "down"


def test_share_key_reads_but_cannot_write(client: TestClient) -> None:
    cid, pid = setup(client)
    n = node(client, cid, "a", None)
    pin(client, pid, node_id=n["id"])
    put(client, pid, png(), "image/png")
    key = client.post("/api/share").json()["key"]
    client.cookies.clear()
    h = {"X-Share-Key": key}
    assert client.get(f"/api/floor-plans?canvas_id={cid}", headers=h).status_code == 200
    assert client.get(f"/api/floor-plans/{pid}", headers=h).status_code == 200
    assert client.get(f"/api/floor-plans/{pid}/image", params={"share": key}).status_code == 200
    assert (
        client.put(
            f"/api/floor-plans/{pid}/image",
            content=png(),
            headers=h | {"Content-Type": "image/png"},
        ).status_code
        == 403
    )
    assert (
        client.post("/api/floor-plans", json={"canvas_id": cid, "name": "x"}, headers=h).status_code
        == 403
    )
    assert client.delete(f"/api/floor-plans/{pid}", headers=h).status_code == 403
    assert (
        client.post(
            f"/api/floor-plans/{pid}/pins", json={"node_id": n["id"], "x": 0, "y": 0}, headers=h
        ).status_code
        == 403
    )
    assert client.get(f"/api/floor-plans?canvas_id={cid}").status_code == 401
