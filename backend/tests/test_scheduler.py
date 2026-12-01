import asyncio
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from gridhaven.checks import events, scheduler
from gridhaven.checks.probes import ProbeResult
from gridhaven.checks.scheduler import purge_old, run_check, run_due
from gridhaven.db import SessionLocal, get_engine
from gridhaven.models import Canvas, Check, CheckKind, CheckResult, CheckState, Node, NodeType

T0 = datetime(2030, 1, 1, tzinfo=UTC)


def make_check(session: Session, **kw) -> Check:
    canvas = Canvas(name=f"c{session.scalar(select(func.count()).select_from(Canvas))}")
    session.add(canvas)
    session.flush()
    node = Node(canvas_id=canvas.id, type=NodeType.vm, label="n")
    session.add(node)
    session.flush()
    data = dict(node_id=node.id, kind=CheckKind.tcp, target="127.0.0.1", port=1) | kw
    check = Check(**data)
    session.add(check)
    session.commit()
    return check


def script(monkeypatch: pytest.MonkeyPatch, *states: CheckState) -> None:
    it = iter(states)

    async def fake(_check):
        return ProbeResult(next(it), 1.0, "")

    monkeypatch.setattr(scheduler, "run_probe", fake)


async def test_state_change_events(session: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    check = make_check(session)
    script(monkeypatch, CheckState.up, CheckState.down, CheckState.down)
    q = events.subscribe()
    try:
        await run_check(session, check, T0)
        assert q.get_nowait()["state"] == "up"
        t1 = T0 + timedelta(seconds=60)
        await run_check(session, check, t1)
        ev = q.get_nowait()
        assert ev["type"] == "check_state" and ev["state"] == "down" and ev["previous"] == "up"
        assert ev["check_id"] == check.id and ev["node_id"] == check.node_id
        assert q.get_nowait() == {"type": "node_event", "canvas_id": check.node.canvas_id}
        assert q.empty()
        await run_check(session, check, t1 + timedelta(seconds=60))
        assert q.empty()
        assert check.last_state == CheckState.down
        assert check.last_change_at == t1
    finally:
        events.unsubscribe(q)
    assert session.scalar(select(func.count()).select_from(CheckResult)) == 3


def test_queue_drops_oldest() -> None:
    q = events.subscribe()
    try:
        for i in range(105):
            events.publish({"i": i})
        assert q.qsize() == 100 and q.get_nowait()["i"] == 5
    finally:
        events.unsubscribe(q)


async def test_run_due(db_url: str, session: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    never = make_check(session)
    fresh = make_check(session)
    stale = make_check(session, interval_s=30)
    off = make_check(session, enabled=False)
    session.add(CheckResult(check_id=fresh.id, at=T0, state=CheckState.up))
    session.add(CheckResult(check_id=stale.id, at=T0 - timedelta(seconds=31), state=CheckState.up))
    session.commit()
    ids = {never.id, stale.id}

    async def fake(_check):
        return ProbeResult(CheckState.up, 1.0, "")

    monkeypatch.setattr(scheduler, "run_probe", fake)
    engine = get_engine(db_url)
    n = await run_due(lambda: SessionLocal(bind=engine), T0)
    assert n == 2
    with SessionLocal(bind=engine) as s:
        got = set(s.scalars(select(CheckResult.check_id).where(CheckResult.at == T0)))
        assert got == ids | {fresh.id}
        assert s.scalar(select(func.count()).where(CheckResult.check_id == off.id)) == 0
    assert await run_due(lambda: SessionLocal(bind=engine), T0 + timedelta(seconds=1)) == 0


def test_purge_old(session: Session) -> None:
    check = make_check(session)
    session.add(CheckResult(check_id=check.id, at=T0 - timedelta(days=15), state=CheckState.up))
    session.add(CheckResult(check_id=check.id, at=T0 - timedelta(days=13), state=CheckState.up))
    session.add(CheckResult(check_id=check.id, at=T0, state=CheckState.up))
    session.commit()
    assert purge_old(session, T0, 14) == 1
    assert session.scalar(select(func.count()).select_from(CheckResult)) == 2


def test_app_runs_scheduler_and_stops(monkeypatch: pytest.MonkeyPatch) -> None:
    from fastapi.testclient import TestClient

    from gridhaven.config import get_settings
    from gridhaven.main import create_app

    monkeypatch.setenv("GRIDHAVEN_CHECKS_ENABLED", "true")
    monkeypatch.setenv("GRIDHAVEN_CHECK_TICK_S", "0.05")
    get_settings.cache_clear()
    with TestClient(create_app()) as c:
        assert c.get("/api/health").status_code == 200
        asyncio.run(asyncio.sleep(0.2))
