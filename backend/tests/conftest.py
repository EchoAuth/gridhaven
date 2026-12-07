import asyncio
import inspect
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from gridhaven.api.agent import reset_rate_limits
from gridhaven.auth.throttle import login_throttle
from gridhaven.config import get_settings
from gridhaven.db import SessionLocal, get_engine
from gridhaven.main import create_app
from gridhaven.metric_buffer import reset_buffer
from gridhaven.migrate import upgrade_to_head


@pytest.fixture(autouse=True)
def _env(monkeypatch: pytest.MonkeyPatch, tmp_path: Path):
    monkeypatch.setenv("GRIDHAVEN_SECRET_KEY", "test")
    monkeypatch.setenv("GRIDHAVEN_STATIC_DIR", str(tmp_path / "missing"))
    monkeypatch.setenv("GRIDHAVEN_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.delenv("GRIDHAVEN_APP_NAME", raising=False)
    monkeypatch.delenv("GRIDHAVEN_DATABASE_URL", raising=False)
    monkeypatch.delenv("GRIDHAVEN_SEED_DEMO", raising=False)
    monkeypatch.setenv("GRIDHAVEN_CHECKS_ENABLED", "false")
    monkeypatch.setenv("GRIDHAVEN_AGENT_METRIC_FLUSH_MS", "0")
    get_settings.cache_clear()
    reset_buffer()
    login_throttle.clear()
    reset_rate_limits()
    yield
    get_engine().dispose()
    get_settings.cache_clear()
    reset_buffer()
    reset_rate_limits()


@pytest.fixture
def db_url(tmp_path: Path) -> str:
    return f"sqlite:///{tmp_path / 'test.db'}"


@pytest.fixture
def session(db_url: str) -> Iterator[Session]:
    upgrade_to_head(db_url)
    engine = get_engine(db_url)
    with SessionLocal(bind=engine) as s:
        yield s
    engine.dispose()


ADMIN_USER = "admin"
ADMIN_PASSWORD = "correct-horse-battery"


@pytest.fixture
def anon_client() -> Iterator[TestClient]:
    with TestClient(create_app()) as c:
        yield c


@pytest.fixture
def client(anon_client: TestClient) -> TestClient:
    res = anon_client.post(
        "/api/auth/setup", json={"username": ADMIN_USER, "password": ADMIN_PASSWORD}
    )
    assert res.status_code == 201
    return anon_client


@pytest.hookimpl(tryfirst=True)
def pytest_pyfunc_call(pyfuncitem: pytest.Function):
    """Run `async def` tests with asyncio.run (no pytest-asyncio dependency)."""
    if inspect.iscoroutinefunction(pyfuncitem.obj):
        args = {n: pyfuncitem.funcargs[n] for n in pyfuncitem._fixtureinfo.argnames}
        asyncio.run(pyfuncitem.obj(**args))
        return True
    return None
