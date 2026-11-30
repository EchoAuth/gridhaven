from fastapi.testclient import TestClient
from sqlalchemy import select

from gridhaven.db import SessionLocal, get_engine
from gridhaven.models import ApiToken


def _make(client: TestClient, name: str = "ci") -> dict:
    res = client.post("/api/tokens", json={"name": name})
    assert res.status_code == 201
    return res.json()


def _bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_create_stores_only_hash(client: TestClient):
    body = _make(client)
    assert body["token"].startswith("gh_")
    assert body["prefix"] == body["token"][3:11]
    assert body["last_used_at"] is None
    with SessionLocal(bind=get_engine()) as s:
        row = s.scalars(select(ApiToken)).one()
        assert body["token"] not in row.token_hash
        assert body["token"][3:] not in row.token_hash


def test_list_hides_secrets_and_revoked(client: TestClient):
    a = _make(client, "a")
    b = _make(client, "b")
    items = client.get("/api/tokens").json()
    assert [i["id"] for i in items] == [b["id"], a["id"]]
    for i in items:
        assert "token" not in i and "token_hash" not in i
    assert client.delete(f"/api/tokens/{a['id']}").status_code == 204
    assert [i["id"] for i in client.get("/api/tokens").json()] == [b["id"]]
    assert client.delete(f"/api/tokens/{a['id']}").status_code == 404
    assert client.delete("/api/tokens/9999").status_code == 404


def test_name_validation(client: TestClient):
    assert client.post("/api/tokens", json={"name": ""}).status_code == 422
    assert client.post("/api/tokens", json={"name": "x" * 81}).status_code == 422


def test_bearer_access_and_revoke(anon_client: TestClient):
    anon_client.post(
        "/api/auth/setup", json={"username": "admin", "password": "correct-horse-battery"}
    )
    made = _make(anon_client)
    anon_client.cookies.clear()
    h = _bearer(made["token"])
    assert anon_client.get("/api/canvases").status_code == 401
    assert anon_client.get("/api/canvases", headers=h).status_code == 200
    res = anon_client.post("/api/canvases", json={"name": "From token"}, headers=h)
    assert res.status_code == 201
    assert anon_client.get("/api/tokens", headers=h).status_code == 200
    assert anon_client.get("/api/canvases", headers=_bearer("gh_garbage")).status_code == 401
    assert anon_client.get("/api/canvases", headers=_bearer("nope")).status_code == 401
    with SessionLocal(bind=get_engine()) as s:
        assert s.scalars(select(ApiToken)).one().last_used_at is not None
    assert anon_client.delete(f"/api/tokens/{made['id']}", headers=h).status_code == 204
    assert anon_client.get("/api/canvases", headers=h).status_code == 401


def test_share_key_cannot_use_tokens(client: TestClient):
    key = client.post("/api/share").json()["key"]
    client.cookies.clear()
    assert client.get("/api/tokens", headers={"X-Share-Key": key}).status_code == 403
