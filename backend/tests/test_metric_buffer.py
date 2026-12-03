import importlib.util
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event, func, select
from test_agents import app_session, auth, enrolled, report_body

from gridhaven.config import get_settings
from gridhaven.main import create_app
from gridhaven.metric_buffer import MetricBuffer, flush_pending, get_buffer, reset_buffer
from gridhaven.models import Agent, AgentMetric

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "loadtest-agents.py"


def configure(monkeypatch: pytest.MonkeyPatch, flush_ms: int = 1000, batch: int = 500) -> None:
    monkeypatch.setenv("GRIDHAVEN_AGENT_METRIC_FLUSH_MS", str(flush_ms))
    monkeypatch.setenv("GRIDHAVEN_AGENT_METRIC_BATCH_MAX", str(batch))
    get_settings.cache_clear()
    reset_buffer()


def row_count() -> int:
    with app_session() as s:
        return s.scalar(select(func.count()).select_from(AgentMetric)) or 0


def row(agent_id: int, at: datetime) -> dict:
    return {
        "agent_id": agent_id,
        "at": at,
        "cpu_pct": 1.0,
        "load1": None,
        "mem_pct": None,
        "swap_pct": None,
        "uptime_s": None,
        "net_rx_bps": None,
        "net_tx_bps": None,
        "disks_json": [],
        "public_ip": "",
    }


def test_report_is_buffered_until_flush(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    configure(monkeypatch)
    token, out = enrolled(client)
    res = client.post("/api/agent/report", json=report_body(), headers=auth(token))
    assert res.status_code == 202
    assert row_count() == 0 and len(get_buffer()) == 1
    with app_session() as s:
        assert flush_pending(s) == 1
    assert row_count() == 1
    assert flush_pending_noop()


def flush_pending_noop() -> bool:
    with app_session() as s:
        return flush_pending(s) == 0


def test_readers_flush_first(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    configure(monkeypatch)
    token, out = enrolled(client)
    client.post("/api/agent/report", json=report_body(), headers=auth(token))
    assert row_count() == 0
    res = client.get(f"/api/nodes/{out['node_id']}/agent")
    assert res.status_code == 200 and res.json()["latest"]["cpu_pct"] == 12.5
    assert row_count() == 1
    client.post("/api/agent/report", json=report_body(), headers=auth(token))
    listing = client.get("/api/agents").json()
    assert listing[0]["latest"]["cpu_pct"] == 12.5 and row_count() == 2


def test_full_buffer_flushes_in_single_inserts(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    configure(monkeypatch, batch=10)
    _, out = enrolled(client)
    buf = get_buffer()
    base = datetime(2030, 1, 1, tzinfo=UTC)
    inserts: list[str] = []
    seen_counts: list[int] = []

    with app_session() as s:
        engine = s.get_bind()

        @event.listens_for(engine, "before_cursor_execute")
        def _count(_conn, _cur, statement, _params, _ctx, _many) -> None:  # type: ignore[no-untyped-def]
            if statement.lstrip().upper().startswith("INSERT INTO AGENT_METRICS"):
                inserts.append(statement)

        try:
            for i in range(30):
                if buf.add(row(out["agent_id"], base + timedelta(seconds=i))):
                    flush_pending(s)
                    seen_counts.append(row_count())
        finally:
            event.remove(engine, "before_cursor_execute", _count)
    assert seen_counts == [10, 20, 30]
    assert len(inserts) == 3
    assert len(buf) == 0


def test_backlog_replay_dedupes_against_buffer(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    configure(monkeypatch)
    token, _ = enrolled(client)
    sent = (datetime.now(UTC) - timedelta(hours=1)).replace(microsecond=0).isoformat()
    body = {**report_body(), "backlog": [{**report_body(), "sent_at": sent}]}
    for _ in range(2):
        assert client.post("/api/agent/report", json=body, headers=auth(token)).status_code == 202
    with app_session() as s:
        flush_pending(s)
    assert row_count() == 3  # one backlog sample plus two live ones


class Boom(Exception):
    pass


class BrokenSession:
    def execute(self, *_a, **_k):  # type: ignore[no-untyped-def]
        raise Boom

    def rollback(self) -> None:
        pass

    def commit(self) -> None:
        raise AssertionError("must not commit")


def test_failed_flush_keeps_rows(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    configure(monkeypatch)
    _, out = enrolled(client)
    buf = MetricBuffer(max_rows=5)
    now = datetime.now(UTC)
    for i in range(3):
        buf.add(row(out["agent_id"], now + timedelta(seconds=i)))
    with pytest.raises(Boom):
        buf.flush(BrokenSession())  # type: ignore[arg-type]
    assert len(buf) == 3
    with app_session() as s:
        assert buf.flush(s) == 3
    assert row_count() == 3 and len(buf) == 0


def test_failed_flush_is_capped() -> None:
    buf = MetricBuffer(max_rows=2)
    for i in range(30):
        buf.add({"agent_id": 1, "at": datetime(2030, 1, 1, tzinfo=UTC) + timedelta(seconds=i)})
    with pytest.raises(Boom):
        buf.flush(BrokenSession())  # type: ignore[arg-type]
    assert len(buf) == 20


def test_shutdown_flushes_buffer(monkeypatch: pytest.MonkeyPatch) -> None:
    configure(monkeypatch, flush_ms=60000)
    with TestClient(create_app()) as c:
        assert (
            c.post(
                "/api/auth/setup", json={"username": "admin", "password": "correct-horse-battery"}
            ).status_code
            == 201
        )
        c.post("/api/canvases", json={"name": "Lab"})
        token, _ = enrolled(c)
        assert (
            c.post("/api/agent/report", json=report_body(), headers=auth(token)).status_code == 202
        )
        assert row_count() == 0
    assert row_count() == 1


def load_script():  # type: ignore[no-untyped-def]
    spec = importlib.util.spec_from_file_location("loadtest_agents", SCRIPT)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


async def test_loadtest_small(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    configure(monkeypatch)
    monkeypatch.setenv("GRIDHAVEN_AGENT_RATE_PER_MIN", "1000")
    get_settings.cache_clear()
    mod = load_script()
    app = create_app()
    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        result = await mod.run(
            "http://test",
            "correct-horse-battery",
            agents=20,
            reports=3,
            interval=0,
            transport=transport,
        )
        assert result["errors"] == 0, result
        assert result["ok"] + result["throttled"] == 60
        with app_session() as s:
            flush_pending(s)
            assert s.scalar(select(func.count()).select_from(Agent)) == 20
    assert row_count() == result["ok"]
