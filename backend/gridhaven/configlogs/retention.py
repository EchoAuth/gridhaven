from datetime import datetime, timedelta

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from gridhaven.config import get_settings
from gridhaven.models import LogEntry, Node


def _prune_node(session: Session, node_id: int, cap: int) -> int:
    ids = list(
        session.scalars(
            select(LogEntry.id)
            .where(LogEntry.node_id == node_id)
            .order_by(LogEntry.ts.desc(), LogEntry.id.desc())
            .offset(cap)
        )
    )
    removed = 0
    for i in range(0, len(ids), 500):
        res = session.execute(delete(LogEntry).where(LogEntry.id.in_(ids[i : i + 500])))
        removed += res.rowcount or 0
    return removed


def prune_logs(session: Session, now: datetime, node_id: int | None = None) -> int:
    """Drop lines past the retention age, then each node's oldest lines beyond the row cap."""
    settings = get_settings()
    cutoff = now - timedelta(days=settings.log_retention_days)
    old = delete(LogEntry).where(LogEntry.ts < cutoff)
    if node_id is not None:
        old = old.where(LogEntry.node_id == node_id)
    removed = session.execute(old).rowcount or 0
    nodes = [node_id] if node_id is not None else list(session.scalars(select(Node.id)))
    for nid in nodes:
        removed += _prune_node(session, nid, settings.log_max_rows_per_node)
    session.commit()
    return removed
