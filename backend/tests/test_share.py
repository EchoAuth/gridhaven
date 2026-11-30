from fastapi.testclient import TestClient


def _enable(client: TestClient) -> str:
    res = client.post("/api/share")
    assert res.status_code == 201
    body = res.json()
    assert body["enabled"] is True and body["key"].startswith("ghs_")
    return body["key"]


def _h(key: str) -> dict[str, str]:
    return {"X-Share-Key": key}


def test_disabled_by_default(client: TestClient):
    assert client.get("/api/share").json() == {"enabled": False, "created_at": None}


def test_share_reads(client: TestClient):
    cid = client.post("/api/canvases", json={"name": "Lab"}).json()["id"]
    key = _enable(client)
    state = client.get("/api/share").json()
    assert state["enabled"] is True and state["created_at"] and "key" not in state
    client.cookies.clear()
    for path in ("/api/canvases", f"/api/canvases/{cid}/nodes", "/api/pages"):
        assert client.get(path, headers=_h(key)).status_code == 200
        assert client.get(path, params={"share": key}).status_code == 200
    assert client.get("/api/canvases").status_code == 401
    assert client.get("/api/canvases", params={"share": "ghs_wrong"}).status_code == 401


def test_share_is_read_only(client: TestClient):
    cid = client.post("/api/canvases", json={"name": "Lab"}).json()["id"]
    key = _enable(client)
    client.cookies.clear()
    h = _h(key)
    assert client.post("/api/canvases", json={"name": "x"}, headers=h).status_code == 403
    assert client.patch(f"/api/canvases/{cid}", json={"name": "y"}, headers=h).status_code == 403
    assert client.delete(f"/api/canvases/{cid}", headers=h).status_code == 403
    assert client.get("/api/discovery/scans", headers=h).status_code == 403
    assert client.post("/api/imports", json={}, headers=h).status_code == 403
    assert client.get("/api/tokens", headers=h).status_code == 403
    assert client.get("/api/share", headers=h).status_code == 403
    assert client.post("/api/share", headers=h).status_code == 403


def test_rotate_and_disable(client: TestClient):
    old = _enable(client)
    new = _enable(client)
    assert old != new
    client.cookies.clear()
    assert client.get("/api/canvases", headers=_h(old)).status_code == 401
    assert client.get("/api/canvases", headers=_h(new)).status_code == 200
    client.post("/api/auth/login", json={"username": "admin", "password": "correct-horse-battery"})
    assert client.delete("/api/share").status_code == 204
    assert client.get("/api/share").json()["enabled"] is False
    client.cookies.clear()
    assert client.get("/api/canvases", headers=_h(new)).status_code == 401


def test_status_reports_share(client: TestClient):
    key = _enable(client)
    client.cookies.clear()
    body = client.get("/api/auth/status", headers=_h(key)).json()
    assert body["share"] is True and body["authenticated"] is False
    assert client.get("/api/auth/status").json()["share"] is False
    assert client.get("/api/auth/status", params={"share": "bad"}).json()["share"] is False


def test_openapi_tags(client: TestClient):
    tags = {t["name"] for t in client.get("/api/openapi.json").json()["tags"]}
    assert {"tokens", "share"} <= tags
