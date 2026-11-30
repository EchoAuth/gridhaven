import io

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from gridhaven.cli import main
from gridhaven.config import get_settings
from gridhaven.db import SessionLocal, get_engine
from gridhaven.models import ApiToken


def _stdin(monkeypatch: pytest.MonkeyPatch, text: str) -> None:
    monkeypatch.setattr("sys.stdin", io.StringIO(text))


def test_reset_password(client: TestClient, monkeypatch: pytest.MonkeyPatch, capsys):
    old_cookie = client.cookies.get("gh_session")
    assert client.get("/api/canvases").status_code == 200
    _stdin(monkeypatch, "brand-new-password\n")
    assert main(["reset-admin", "--password-stdin"]) == 0
    out = capsys.readouterr().out
    assert "Admin password reset for admin." in out
    assert "brand-new-password" not in out
    client.cookies.clear()
    client.cookies.set("gh_session", old_cookie)
    assert client.get("/api/canvases").status_code == 401
    client.cookies.clear()
    bad = client.post(
        "/api/auth/login", json={"username": "admin", "password": "correct-horse-battery"}
    )
    assert bad.status_code == 401
    ok = client.post(
        "/api/auth/login", json={"username": "admin", "password": "brand-new-password"}
    )
    assert ok.status_code == 200


def test_rename(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    _stdin(monkeypatch, "brand-new-password\n")
    assert main(["reset-admin", "--password-stdin", "--username", "root"]) == 0
    client.cookies.clear()
    res = client.post(
        "/api/auth/login", json={"username": "root", "password": "brand-new-password"}
    )
    assert res.status_code == 200


def test_short_password(client: TestClient, monkeypatch: pytest.MonkeyPatch, capsys):
    _stdin(monkeypatch, "short\n")
    assert main(["reset-admin", "--password-stdin"]) == 1
    assert "at least 10" in capsys.readouterr().err
    assert client.get("/api/canvases").status_code == 200


def test_no_user_needs_username(monkeypatch: pytest.MonkeyPatch, capsys):
    _stdin(monkeypatch, "brand-new-password\n")
    assert main(["reset-admin", "--password-stdin"]) == 1
    assert "--username" in capsys.readouterr().err
    _stdin(monkeypatch, "brand-new-password\n")
    assert main(["reset-admin", "--password-stdin", "--username", "admin"]) == 0
    with TestClient(__import__("gridhaven.main", fromlist=["create_app"]).create_app()) as c:
        res = c.post(
            "/api/auth/login", json={"username": "admin", "password": "brand-new-password"}
        )
        assert res.status_code == 200


def test_revoke_tokens(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    client.post("/api/tokens", json={"name": "a"})
    client.post("/api/tokens", json={"name": "b"})
    _stdin(monkeypatch, "brand-new-password\n")
    assert main(["reset-admin", "--password-stdin", "--revoke-tokens"]) == 0
    with SessionLocal(bind=get_engine(get_settings().db_url)) as s:
        rows = list(s.scalars(select(ApiToken)))
    assert len(rows) == 2 and all(r.revoked for r in rows)
