"""Remote service checks the agent probes itself and reports: stored as ordinary checks."""

import logging
from datetime import datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from gridhaven.checks.probes import ProbeResult
from gridhaven.models import Agent, Check, CheckKind, CheckState

log = logging.getLogger(__name__)
SOURCE = "agent"
PROBE_FIELDS = ("kind", "target", "port", "expect_status", "keyword")


def _upsert(
    session: Session, agent: Agent, node_id: int, item: dict[str, Any], rows: dict[str, Check]
) -> Check:
    check = rows.get(item["key"])
    wanted = {
        "kind": CheckKind(item["kind"]),
        "target": item["target"],
        "port": item.get("port"),
        "expect_status": item.get("expect_status"),
        "keyword": item.get("keyword"),
    }
    if check is None:
        check = Check(
            node_id=node_id,
            source=SOURCE,
            remote_key=item["key"],
            interval_s=max(agent.interval_s, 10),
            timeout_s=5,
            **wanted,
        )
        session.add(check)
        session.flush()
        rows[item["key"]] = check
        return check
    for name, value in wanted.items():
        if getattr(check, name) != value:
            setattr(check, name, value)
    return check


def sync_remote_checks(
    session: Session, agent: Agent, node_id: int | None, items: list[dict[str, Any]], now: datetime
) -> None:
    """Upsert the reported checks, record their results and prune the unsent ones; never raises."""
    if node_id is None:
        return
    from gridhaven.checks.scheduler import _record

    try:
        rows = {
            c.remote_key: c
            for c in session.scalars(
                select(Check).where(Check.node_id == node_id, Check.source == SOURCE)
            )
            if c.remote_key is not None
        }
        sent = {i["key"] for i in items}
        for key, row in list(rows.items()):
            if key not in sent:
                session.delete(row)
                del rows[key]
        session.commit()
        todo = [(_upsert(session, agent, node_id, i, rows), i) for i in dict_by_key(items)]
        session.commit()
    except Exception:
        log.exception("agent %s: could not store remote checks", agent.id)
        session.rollback()
        return
    for check, item in todo:
        if not check.enabled:
            continue
        try:
            probe = ProbeResult(
                CheckState(item["state"]), item.get("latency_ms"), item.get("detail") or ""
            )
            _record(session, check, probe, now)
        except Exception:
            log.exception("agent %s: could not record check %s", agent.id, check.id)
            session.rollback()


def dict_by_key(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The last item wins when a key repeats."""
    return list({i["key"]: i for i in items}.values())
