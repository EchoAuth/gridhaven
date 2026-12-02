from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from test_api_cables import node
from test_api_racks import canvas

from gridhaven import media_files
from gridhaven.config import get_settings

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 24
PDF = b"%PDF-1.4\n%%EOF\n"
WEBP = b"RIFF\x04\x00\x00\x00WEBPVP8 "


def up(
    client: TestClient,
    nid: int,
    body: bytes = PNG,
    mime: str = "image/png",
    **params: str,
):  # type: ignore[no-untyped-def]
    return client.post(
        "/api/media",
        params={"node_id": nid, **params},
        content=body,
        headers={"Content-Type": mime},
    )


def files() -> list[Path]:
    folder = media_files.media_dir(get_settings().data_dir)
    return sorted(folder.glob("*")) if folder.is_dir() else []


def setup(client: TestClient) -> int:
    return node(client, canvas(client), "sw1", None)["id"]


def test_upload_png_roundtrip(client: TestClient) -> None:
    nid = setup(client)
    res = up(client, nid, filename="front panel.png")
    assert res.status_code == 201, res.text
    m = res.json()
    assert m["kind"] == "photo"
    assert m["title"] == "front panel"
    assert m["original_name"] == "front panel.png"
    assert m["node_name"] == "sw1"
    assert m["size_bytes"] == len(PNG)
    assert len(m["sha256"]) == 64
    assert m["url"] == f"/api/media/{m['id']}/file"
    assert len(files()) == 1
    assert files()[0].name.startswith(f"n{nid}-")
    got = client.get(m["url"])
    assert got.content == PNG
    assert got.headers["content-type"] == "image/png"
    assert got.headers["x-content-type-options"] == "nosniff"
    assert got.headers["cache-control"] == "private, max-age=3600"
    assert got.headers["content-disposition"].startswith('inline; filename="front panel.png"')


def test_pdf_webp_and_titles(client: TestClient) -> None:
    nid = setup(client)
    pdf = up(client, nid, PDF, "application/pdf", filename="manual.pdf", title="User guide")
    assert pdf.status_code == 201
    assert pdf.json()["kind"] == "manual"
    assert pdf.json()["title"] == "User guide"
    assert up(client, nid, WEBP, "image/webp").json()["title"] == "upload"
    other = up(client, nid, PNG + b"x", filename="../../etc/p.png").json()
    assert other["original_name"] == "p.png"
    assert up(client, nid, PNG + b"y", filename="").json()["title"] == "upload"


def test_content_disposition_is_quote_safe(client: TestClient) -> None:
    nid = setup(client)
    m = up(client, nid, filename='a"bé.png').json()
    header = client.get(m["url"]).headers["content-disposition"]
    assert 'filename="a_b_.png"' in header
    assert "filename*=UTF-8''" in header


def test_rejects_bad_uploads(client: TestClient) -> None:
    nid = setup(client)
    assert up(client, nid, b"GIF89a....", "image/png").status_code == 415
    assert up(client, nid, b"hello", "text/plain").status_code == 415
    assert up(client, nid, b"", "text/plain").status_code == 415
    assert up(client, nid, b"", "image/png").status_code == 422
    assert up(client, nid, PDF, "image/png").status_code == 415
    assert up(client, 9999).status_code == 404
    assert files() == []


def test_size_cap(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    nid = setup(client)
    monkeypatch.setenv("GRIDHAVEN_MEDIA_MAX_BYTES", "16")
    get_settings.cache_clear()
    assert up(client, nid, PNG + b"0" * 10).status_code == 413
    assert files() == []
    assert client.get("/api/media").json() == []


def test_duplicate_returns_existing(client: TestClient) -> None:
    nid = setup(client)
    first = up(client, nid)
    second = up(client, nid)
    assert (first.status_code, second.status_code) == (201, 200)
    assert first.json()["id"] == second.json()["id"]
    assert len(files()) == 1
    other = node(client, client.get("/api/canvases").json()[0]["id"], "sw2", None)["id"]
    assert up(client, other).status_code == 201


def test_list_filters_summary_patch(client: TestClient) -> None:
    cid = canvas(client)
    a = node(client, cid, "a", None)["id"]
    b = node(client, cid, "b", None)["id"]
    p1 = up(client, a).json()
    p2 = up(client, a, PDF, "application/pdf").json()
    p3 = up(client, b, PNG + b"z").json()
    allm = client.get("/api/media").json()
    assert [m["id"] for m in allm] == [p3["id"], p2["id"], p1["id"]]
    assert [m["id"] for m in client.get("/api/media", params={"node_id": a}).json()] == [
        p2["id"],
        p1["id"],
    ]
    assert [m["id"] for m in client.get("/api/media", params={"kind": "manual"}).json()] == [
        p2["id"]
    ]
    assert client.get("/api/media", params={"node_id": b, "kind": "manual"}).json() == []
    assert client.get("/api/media/summary").json() == {
        "total_files": 3,
        "total_bytes": len(PNG) * 2 + len(PDF) + 1,
        "photos": 2,
        "manuals": 1,
        "devices_with_media": 2,
    }
    patched = client.patch(f"/api/media/{p1['id']}", json={"title": " Rack front "})
    assert patched.json()["title"] == "Rack front"
    assert client.patch(f"/api/media/{p1['id']}", json={"title": ""}).status_code == 422
    assert client.patch(f"/api/media/{p1['id']}", json={"title": None}).status_code == 422
    assert client.get(f"/api/media/{p1['id']}").json()["title"] == "Rack front"
    for path in ("/api/media/999", "/api/media/999/file"):
        assert client.get(path).status_code == 404
    assert client.patch("/api/media/999", json={"title": "x"}).status_code == 404
    assert client.delete("/api/media/999").status_code == 404


def test_empty_summary(client: TestClient) -> None:
    assert client.get("/api/media/summary").json() == {
        "total_files": 0,
        "total_bytes": 0,
        "photos": 0,
        "manuals": 0,
        "devices_with_media": 0,
    }


def test_missing_file_is_404(client: TestClient) -> None:
    m = up(client, setup(client)).json()
    files()[0].unlink()
    assert client.get(m["url"]).status_code == 404


def test_delete_media_and_node(client: TestClient) -> None:
    cid = canvas(client)
    a = node(client, cid, "a", None)["id"]
    m = up(client, a).json()
    up(client, a, PDF, "application/pdf")
    assert len(files()) == 2
    assert client.delete(f"/api/media/{m['id']}").status_code == 204
    assert len(files()) == 1
    assert client.get(f"/api/media/{m['id']}").status_code == 404
    assert client.delete(f"/api/nodes/{a}").status_code == 204
    assert files() == []
    assert client.get("/api/media").json() == []


def test_auth_and_share(client: TestClient) -> None:
    nid = setup(client)
    m = up(client, nid).json()
    key = client.post("/api/share").json()["key"]
    client.cookies.clear()
    h = {"X-Share-Key": key}
    assert client.get("/api/media").status_code == 401
    assert up(client, nid).status_code == 401
    assert client.get("/api/media", headers=h).status_code == 200
    assert client.get("/api/media/summary", headers=h).status_code == 200
    assert client.get(m["url"], params={"share": key}).status_code == 200
    shared = client.post(
        "/api/media",
        params={"node_id": nid},
        content=PNG + b"q",
        headers=h | {"Content-Type": "image/png"},
    )
    assert shared.status_code == 403
    assert client.delete(f"/api/media/{m['id']}", headers=h).status_code == 403
    assert client.patch(f"/api/media/{m['id']}", json={"title": "x"}, headers=h).status_code == 403


def test_sniff_and_safe_paths(tmp_path: Path) -> None:
    assert media_files.sniff(PNG) == "image/png"
    assert media_files.sniff(b"\xff\xd8\xff\xe0") == "image/jpeg"
    assert media_files.sniff(WEBP) == "image/webp"
    assert media_files.sniff(PDF) == "application/pdf"
    assert media_files.sniff(b"RIFF\x00\x00\x00\x00WAVE") is None
    assert media_files.sniff(b"") is None
    name = media_files.store(tmp_path, 3, "png", PNG)
    assert media_files.read(tmp_path, name) == PNG
    secret = tmp_path / "secret"
    secret.write_bytes(b"s")
    assert media_files.read(tmp_path / "media", "../secret") is None
    assert media_files.read(tmp_path, "../x") is None
    media_files.remove(tmp_path / "media", "../secret")
    media_files.remove(tmp_path, "../x")
    assert secret.exists()
    media_files.remove(tmp_path, name)
    assert media_files.read(tmp_path, name) is None
