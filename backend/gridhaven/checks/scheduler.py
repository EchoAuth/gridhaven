import asyncio
import logging
from collections.abc import Callable
from contextlib import AbstractContextManager
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from gridhaven import agent_rollups, agents, events_log
from gridhaven.alerts import engine as alert_engine
from gridhaven.alerts.dispatch import dispatch_due
from gridhaven.checks import events
from gridhaven.checks.probes import ProbeResult, run_probe
from gridhaven.config import Settings
from gridhaven.configlogs.retention import prune_logs
from gridhaven.db import SessionLocal, get_engine, utcnow
from gridhaven.health import upsert_cert
from gridhaven.models import (
    Check,
    CheckKind,
    CheckResult,
    CheckState,
    NodeEvent,
    NodePort,
    PortSource,
)
from gridhaven.snmp.poller import poll_due

log = logging.getLogger(__name__)

CONCURRENCY = 32
PURGE_EVERY_S = 3600
ROLLUP_EVERY_S = 300
EVENT_DAYS = 30
OBSERVED_SOURCES = (
    PortSource.lldp,
    PortSource.cdp,
    PortSource.mac,
    PortSource.arp,
    PortSource.snmp,
)

SessionFactory = Callable[[], AbstractContextManager[Session]]


def _aware(value: datetime) -> datetime:
    # SQLite hands back naive datetimes; everything we store is UTC.
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value


def _record(session: Session, check: Check, probe: ProbeResult, now: datetime) -> CheckResult:
    result = CheckResult(
        check_id=check.id,
        at=now,
        state=probe.state,
        latency_ms=probe.latency_ms,
        detail=probe.detail,
    )
    session.add(result)
    previous = check.last_state
    changed = probe.state != previous
    if changed:
        check.last_state = probe.state
        check.last_change_at = now
    kind = None
    if changed and probe.state == CheckState.down:
        kind = "down"
    elif changed and probe.state == CheckState.up and previous == CheckState.down:
        kind = "up"
    if kind is not None:
        events_log.record(session, check.node, kind, f"{check.kind.value} {check.target}", now)
    session.commit()
    if changed:
        events.publish(
            {
                "type": "check_state",
                "check_id": check.id,
                "node_id": check.node_id,
                "state": probe.state.value,
                "previous": previous.value,
                "at": now.isoformat(),
            }
        )
    if kind is not None:
        events_log.notify(check.node.canvas_id)
    try:
        alert_engine.on_result(session, check, probe.state, now)
    except Exception:
        session.rollback()
        log.exception("alert evaluation failed")
    if probe.cert:
        try:
            upsert_cert(session, check.node_id, probe.cert_name, probe.cert, now)
        except Exception:
            session.rollback()
            log.exception("storing certificate info failed")
    return result


async def run_check(session: Session, check: Check, now: datetime | None = None) -> CheckResult:
    probe = await run_probe(check)
    return _record(session, check, probe, now or utcnow())


async def run_due(session_factory: SessionFactory, now: datetime) -> int:
    with session_factory() as session:
        last = (
            select(CheckResult.check_id, func.max(CheckResult.at).label("last_at"))
            .group_by(CheckResult.check_id)
            .subquery()
        )
        rows = session.execute(
            select(Check, last.c.last_at)
            .outerjoin(last, last.c.check_id == Check.id)
            .where(
                Check.enabled.is_(True),
                Check.kind != CheckKind.agent,
                Check.source != "agent",
            )
            .order_by(Check.id)
        ).all()
        due = [
            check
            for check, last_at in rows
            if last_at is None or (now - _aware(last_at)).total_seconds() >= check.interval_s
        ]
        session.expunge_all()
    if not due:
        return 0

    sem = asyncio.Semaphore(CONCURRENCY)

    async def probe(check: Check) -> ProbeResult:
        async with sem:
            return await run_probe(check)

    probes = await asyncio.gather(*(probe(c) for c in due))
    for check, result in zip(due, probes, strict=True):
        with session_factory() as session:
            current = session.get(Check, check.id)
            if current is not None:  # deleted while probing
                _record(session, current, result, now)
    return len(due)


def purge_old(session: Session, now: datetime, days: int, observation_ttl_hours: int = 24) -> int:
    cutoff = now - timedelta(days=days)
    res = session.execute(delete(CheckResult).where(CheckResult.at < cutoff))
    session.execute(delete(NodeEvent).where(NodeEvent.at < now - timedelta(days=EVENT_DAYS)))
    session.execute(
        delete(NodePort).where(
            NodePort.source.in_(OBSERVED_SOURCES),
            NodePort.observed_at < now - timedelta(hours=observation_ttl_hours),
        )
    )
    session.commit()
    return res.rowcount or 0


async def scheduler_loop(settings: Settings) -> None:
    engine = get_engine(settings.db_url)

    def factory() -> Session:
        return SessionLocal(bind=engine)

    last_purge: datetime | None = None
    last_rollup: datetime | None = None
    snmp_task: asyncio.Task[None] | None = None
    alert_task: asyncio.Task[None] | None = None

    async def send_alerts(at: datetime) -> None:
        try:
            await dispatch_due(factory, at, settings)
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("alert dispatch failed")

    async def poll_snmp(at: datetime) -> None:
        try:
            await poll_due(factory, at)
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("snmp polling failed")

    try:
        while True:
            try:
                now = utcnow()
                await run_due(factory, now)
                with factory() as session:
                    agents.sweep_offline(session, now)
                # SNMP walks are slow: run them beside the checks, one pass at a time.
                if settings.snmp_enabled and (snmp_task is None or snmp_task.done()):
                    snmp_task = asyncio.create_task(poll_snmp(now))
                if alert_task is None or alert_task.done():
                    alert_task = asyncio.create_task(send_alerts(now))
                if last_rollup is None or (now - last_rollup).total_seconds() >= ROLLUP_EVERY_S:
                    with factory() as session:
                        agent_rollups.rollup(session, now, settings.agent_metrics_raw_hours)
                    last_rollup = now
                if last_purge is None or (now - last_purge).total_seconds() >= PURGE_EVERY_S:
                    with factory() as session:
                        purge_old(
                            session,
                            now,
                            settings.check_retention_days,
                            settings.observation_ttl_hours,
                        )
                        prune_logs(session, now)
                        agents.purge_metrics(
                            session,
                            now,
                            settings.agent_metrics_raw_hours,
                            settings.agent_metrics_5m_days,
                            settings.agent_metrics_days,
                        )
                    last_purge = now
            except asyncio.CancelledError:
                raise
            except Exception:
                log.exception("check scheduler iteration failed")
            await asyncio.sleep(settings.check_tick_s)
    finally:
        pending = [t for t in (snmp_task, alert_task) if t is not None and not t.done()]
        for t in pending:
            t.cancel()
        if pending:
            await asyncio.gather(*pending, return_exceptions=True)
