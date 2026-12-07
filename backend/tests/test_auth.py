import time

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from gridhaven.auth import SESSION_COOKIE, hash_password, verify_password
from gridhaven.config import get_settings
from gridhaven.db import SessionLocal, get_engine
from gridhaven.models import User

ADMIN_USER = "admin"
ADMIN_PASSWORD = "correct-horse-battery"
CREDS = {"username": ADMIN_USER, "password": ADMIN_PASSWORD}


def test_fresh_status(anon_client: TestClient) -> None:
    assert anon_client.get("/api/auth/status").json() == {
        "setup_required": True,
        "setup_token_required": False,
        "authenticated": False,
        "username": None,
        "share": False,
    }


def test_public_and_protected(anon_client: TestClient) -> None:
    assert anon_client.get("/api/canvases").status_code == 401
    assert anon_client.get("/api/canvases").json() == {"detail": "Not authenticated"}
    assert anon_client.get("/api/health").status_code == 200
    assert anon_client.get("/api/meta").status_code == 200
    res = anon_client.get("/api/openapi.json")
    assert res.status_code == 200
    assert "auth" in {t["name"] for t in res.json()["tags"]}
    assert anon_client.get("/api/events").status_code == 401


def test_setup(anon_client: TestClient) -> None:
    res = anon_client.post("/api/auth/setup", json={"username": "a", "password": "123456789"})
    assert res.status_code == 422
    res = anon_client.post("/api/auth/setup", json=CREDS)
    assert res.status_code == 201
    assert res.json() == {"username": ADMIN_USER}
    header = res.headers["set-cookie"]
    assert SESSION_COOKIE in header
    assert "HttpOnly" in header and "SameSite=lax" in header.replace("Lax", "lax")
    status = anon_client.get("/api/auth/status").json()
    assert status == {
        "setup_required": False,
        "setup_token_required": False,
        "authenticated": True,
        "username": ADMIN_USER,
        "share": False,
    }
    assert anon_client.post("/api/auth/setup", json=CREDS).status_code == 409


def test_hash_is_argon2(client: TestClient) -> None:
    with SessionLocal(bind=get_engine()) as s:
        user = s.scalar(select(User))
        assert user is not None and user.password_hash.startswith("$argon2")
    assert not verify_password("garbage", "x")
    assert verify_password(hash_password("pw-long-enough"), "pw-long-enough")


def test_login(anon_client: TestClient) -> None:
    assert anon_client.post("/api/auth/login", json=CREDS).json() == {"detail": "Setup required"}
    anon_client.post("/api/auth/setup", json=CREDS)
    anon_client.post("/api/auth/logout")
    bad = anon_client.post("/api/auth/login", json={**CREDS, "password": "nope-nope-nope"})
    assert bad.status_code == 401
    assert bad.json() == {"detail": "Invalid username or password"}
    unknown = anon_client.post("/api/auth/login", json={**CREDS, "username": "x"})
    assert unknown.json() == bad.json()
    assert anon_client.get("/api/canvases").status_code == 401
    assert anon_client.post("/api/auth/login", json=CREDS).status_code == 200
    assert anon_client.get("/api/canvases").status_code == 200
    with SessionLocal(bind=get_engine()) as s:
        user = s.scalar(select(User))
        assert user is not None and user.last_login_at is not None


def test_logout(client: TestClient) -> None:
    assert client.post("/api/auth/logout").status_code == 204
    assert client.get("/api/canvases").status_code == 401
    assert client.post("/api/auth/logout").status_code == 204


def test_logout_revokes_a_copied_cookie(client: TestClient) -> None:
    copied = client.cookies[SESSION_COOKIE]
    assert client.post("/api/auth/logout").status_code == 204
    client.cookies.set(SESSION_COOKIE, copied)
    assert client.get("/api/canvases").status_code == 401
    assert client.get("/api/auth/status").json()["authenticated"] is False
    client.cookies.clear()
    assert client.post("/api/auth/login", json=CREDS).status_code == 200
    assert client.get("/api/canvases").status_code == 200


def test_logout_without_a_valid_session_is_harmless(anon_client: TestClient) -> None:
    assert anon_client.post("/api/auth/logout").status_code == 204
    anon_client.cookies.set(SESSION_COOKIE, "garbage.value")
    assert anon_client.post("/api/auth/logout").status_code == 204


def test_session_from_before_the_epoch_stays_valid(client: TestClient) -> None:
    import base64
    import hashlib
    import hmac

    with SessionLocal(bind=get_engine()) as s:
        user = s.scalar(select(User))
        assert user is not None and user.session_epoch == 0
        fp = hashlib.sha256(user.password_hash.encode()).hexdigest()[:16]
        payload = f"{user.id}.{int(time.time())}.{fp}"
    key = get_settings().secret_key.encode()
    sig = hmac.new(key, payload.encode(), hashlib.sha256).hexdigest()
    legacy = f"{base64.urlsafe_b64encode(payload.encode()).decode()}.{sig}"
    client.cookies.set(SESSION_COOKIE, legacy)
    assert client.get("/api/canvases").status_code == 200


def test_tampered_cookie(client: TestClient) -> None:
    value = client.cookies[SESSION_COOKIE]
    bad = value[:-1] + ("0" if value[-1] != "0" else "1")
    client.cookies.set(SESSION_COOKIE, bad)
    assert client.get("/api/canvases").status_code == 401


def test_expired_cookie(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    later = time.time() + (get_settings().session_days * 86400) + 10
    monkeypatch.setattr(time, "time", lambda: later)
    assert client.get("/api/canvases").status_code == 401


def test_password_change(client: TestClient) -> None:
    old = client.cookies[SESSION_COOKIE]
    new_pw = "another-long-password"
    wrong = client.post(
        "/api/auth/password", json={"current_password": "bad", "new_password": new_pw}
    )
    assert wrong.status_code == 401
    res = client.post(
        "/api/auth/password", json={"current_password": ADMIN_PASSWORD, "new_password": new_pw}
    )
    assert res.status_code == 204
    new = client.cookies[SESSION_COOKIE]
    assert new != old
    client.cookies.set(SESSION_COOKIE, old)
    assert client.get("/api/canvases").status_code == 401
    client.cookies.set(SESSION_COOKIE, new)
    assert client.get("/api/canvases").status_code == 200
    client.cookies.clear()
    assert client.post("/api/auth/login", json=CREDS).status_code == 401
    assert client.post("/api/auth/login", json={**CREDS, "password": new_pw}).status_code == 200
