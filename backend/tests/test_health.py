from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from gridhaven.config import Settings, get_settings
from gridhaven.main import create_app


def test_health() -> None:
    with TestClient(create_app()) as client:
        res = client.get("/api/health")
    assert res.status_code == 200
    default_name = Settings.model_fields["app_name"].default
    assert res.json() == {
        "status": "ok",
        "version": "0.1.0",
        "app_name": default_name,
        "db": "ok",
    }


def test_startup_creates_db_file(tmp_path: Path) -> None:
    db_file = tmp_path / "data" / "gridhaven.db"
    assert not db_file.exists()
    with TestClient(create_app()):
        assert db_file.is_file()


def test_startup_seeds_when_enabled(monkeypatch: pytest.MonkeyPatch) -> None:
    from sqlalchemy import func, select

    from gridhaven.db import SessionLocal, get_engine
    from gridhaven.models import Canvas

    monkeypatch.setenv("GRIDHAVEN_SEED_DEMO", "true")
    get_settings.cache_clear()
    with TestClient(create_app()):
        with SessionLocal(bind=get_engine()) as s:
            assert s.scalar(select(func.count()).select_from(Canvas)) == 1


def test_meta_uses_env_override(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GRIDHAVEN_APP_NAME", "Foo")
    get_settings.cache_clear()
    with TestClient(create_app()) as client:
        res = client.get("/api/meta")
    assert res.status_code == 200
    assert res.json() == {"app_name": "Foo", "version": "0.1.0"}


def test_spa_fallback(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    static = tmp_path / "dist"
    static.mkdir()
    (static / "index.html").write_text("<html>spa</html>")
    monkeypatch.setenv("GRIDHAVEN_STATIC_DIR", str(static))
    get_settings.cache_clear()
    client = TestClient(create_app())
    res = client.get("/some/route")
    assert res.status_code == 200
    assert "spa" in res.text
    assert client.get("/").status_code == 200


def test_unknown_api_route_is_json_404(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    static = tmp_path / "dist"
    static.mkdir()
    (static / "index.html").write_text("<html>spa</html>")
    monkeypatch.setenv("GRIDHAVEN_STATIC_DIR", str(static))
    get_settings.cache_clear()
    res = TestClient(create_app()).get("/api/x")
    assert res.status_code == 404
    assert res.headers["content-type"].startswith("application/json")
