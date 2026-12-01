from fastapi.testclient import TestClient


def test_default_is_system(client: TestClient):
    res = client.get("/api/settings/ui")
    assert res.status_code == 200
    assert res.json() == {"theme": "system"}


def test_put_then_get_round_trip(client: TestClient):
    assert client.put("/api/settings/ui", json={"theme": "dusk"}).json() == {"theme": "dusk"}
    assert client.get("/api/settings/ui").json() == {"theme": "dusk"}
    assert client.put("/api/settings/ui", json={"theme": "ink"}).status_code == 200
    assert client.get("/api/settings/ui").json() == {"theme": "ink"}


def test_rejects_unknown_and_missing(client: TestClient):
    assert client.put("/api/settings/ui", json={"theme": "neon"}).status_code == 422
    assert client.put("/api/settings/ui", json={}).status_code == 422
    assert client.get("/api/settings/ui").json() == {"theme": "system"}


def test_requires_login(anon_client: TestClient):
    assert anon_client.get("/api/settings/ui").status_code == 401
    assert anon_client.put("/api/settings/ui", json={"theme": "ink"}).status_code == 401


def test_share_key_cannot_put(client: TestClient):
    key = client.post("/api/share").json()["key"]
    client.cookies.clear()
    res = client.put("/api/settings/ui", json={"theme": "ink"}, headers={"X-Share-Key": key})
    assert res.status_code == 403


def test_bearer_token_works(client: TestClient):
    token = client.post("/api/tokens", json={"name": "ci"}).json()["token"]
    client.cookies.clear()
    h = {"Authorization": f"Bearer {token}"}
    assert client.put("/api/settings/ui", json={"theme": "paper"}, headers=h).status_code == 200
    assert client.get("/api/settings/ui", headers=h).json() == {"theme": "paper"}
