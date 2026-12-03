"""Downsample raw agent metrics into 5 min and 1 h buckets (avg and max).

Raw rows are kept for a short window only. Buckets are UTC epoch multiples of their size and
are rolled up once complete; the latest existing bucket is recomputed so re-runs are idempotent.
"""

from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import ColumnElement, Integer, cast, delete, exists, func, select
from sqlalchemy.orm import Session

from gridhaven.metric_buffer import flush_pending
from gridhaven.models import Agent, AgentMetric, AgentMetricRollup

BUCKETS = (300, 3600)
FIELDS = (
    ("cpu", AgentMetric.cpu_pct),
    ("mem", AgentMetric.mem_pct),
    ("load1", AgentMetric.load1),
    ("net_rx", AgentMetric.net_rx_bps),
    ("net_tx", AgentMetric.net_tx_bps),
)


def floor_bucket(at: datetime, bucket_s: int) -> datetime:
    at = at.replace(tzinfo=UTC) if at.tzinfo is None else at.astimezone(UTC)
    epoch = int(at.timestamp())
    return datetime.fromtimestamp(epoch - epoch % bucket_s, UTC)


def _epoch(session: Session, col: Any) -> ColumnElement[int]:
    """Integer seconds since the epoch of a datetime column, in SQL."""
    if session.get_bind().dialect.name == "sqlite":
        return cast(func.strftime("%s", col), Integer)
    return cast(func.extract("epoch", col), Integer)


def _naive(at: datetime) -> datetime:
    return at.astimezone(UTC).replace(tzinfo=None) if at.tzinfo else at


def rollup(session: Session, now: datetime, raw_hours: int) -> dict[int, int]:
    """Aggregate raw rows of complete buckets into rollups. Commits; returns rows written."""
    flush_pending(session)
    written = {b: 0 for b in BUCKETS}
    epoch = _epoch(session, AgentMetric.at)
    horizon = now - timedelta(hours=raw_hours)  # raw rows older than this may be gone
    for agent_id in session.scalars(select(Agent.id).order_by(Agent.id)).all():
        for size in BUCKETS:
            end = floor_bucket(now, size)  # buckets starting before this are complete
            latest = session.scalar(
                select(func.max(AgentMetricRollup.at)).where(
                    AgentMetricRollup.agent_id == agent_id, AgentMetricRollup.bucket_s == size
                )
            )
            start = floor_bucket(latest, size) if latest is not None else None
            if start is not None and start < horizon:
                start = floor_bucket(horizon, size)  # older raw rows may be partly purged
            bucket = (epoch // size).label("b")
            cols: list[Any] = [bucket, func.count(AgentMetric.id)]
            for _, col in FIELDS:
                cols += [func.avg(col), func.max(col)]
            stmt = (
                select(*cols)
                .where(AgentMetric.agent_id == agent_id, AgentMetric.at < _naive(end))
                .group_by(bucket)
                .order_by(bucket)
            )
            if start is not None:
                stmt = stmt.where(AgentMetric.at >= _naive(start))
            existing = {
                _epoch_of(r.at): r
                for r in session.scalars(
                    select(AgentMetricRollup).where(
                        AgentMetricRollup.agent_id == agent_id,
                        AgentMetricRollup.bucket_s == size,
                        *([AgentMetricRollup.at >= _naive(start)] if start is not None else []),
                    )
                )
            }
            for row in session.execute(stmt).all():
                at = datetime.fromtimestamp(int(row[0]) * size, UTC)
                values: dict[str, Any] = {"samples": row[1]}
                for i, (name, _) in enumerate(FIELDS):
                    values[f"{name}_avg"] = row[2 + 2 * i]
                    values[f"{name}_max"] = row[3 + 2 * i]
                current = existing.get(int(at.timestamp()))
                if current is None:
                    session.add(
                        AgentMetricRollup(agent_id=agent_id, bucket_s=size, at=at, **values)
                    )
                    written[size] += 1
                else:
                    changed = any(getattr(current, k) != v for k, v in values.items())
                    for k, v in values.items():
                        setattr(current, k, v)
                    written[size] += int(changed)
    session.commit()
    return written


def _epoch_of(at: datetime) -> int:
    return int((at.replace(tzinfo=UTC) if at.tzinfo is None else at).timestamp())


def purge(
    session: Session, now: datetime, raw_hours: int, five_min_days: int, metrics_days: int
) -> None:
    """Drop old raw rows (only once rolled up, never the newest per agent) and old rollups."""
    flush_pending(session)
    cutoff = _naive(now - timedelta(hours=raw_hours))
    keep = []
    for agent_id in session.scalars(select(Agent.id)).all():
        newest = session.scalar(
            select(AgentMetric.id)
            .where(AgentMetric.agent_id == agent_id)
            .order_by(AgentMetric.at.desc(), AgentMetric.id.desc())
            .limit(1)
        )
        if newest is not None:
            keep.append(newest)
    raw_epoch = _epoch(session, AgentMetric.at)
    rolled = exists().where(
        AgentMetricRollup.agent_id == AgentMetric.agent_id,
        AgentMetricRollup.bucket_s == 300,
        _epoch(session, AgentMetricRollup.at) == raw_epoch - raw_epoch % 300,
    )
    session.execute(
        delete(AgentMetric)
        .where(AgentMetric.at < cutoff, AgentMetric.id.not_in(keep), rolled)
        .execution_options(synchronize_session=False)
    )
    for size, days in ((300, five_min_days), (3600, metrics_days)):
        session.execute(
            delete(AgentMetricRollup).where(
                AgentMetricRollup.bucket_s == size,
                AgentMetricRollup.at < _naive(now - timedelta(days=days)),
            )
        )
    session.commit()
