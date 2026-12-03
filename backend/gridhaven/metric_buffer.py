"""In-process buffer for agent metric rows, written as one bulk insert per flush.

Reports append here instead of inserting in the request transaction. A background loop flushes
every `agent_metric_flush_ms`, a full buffer flushes at once, readers flush before they query and
the lifespan flushes once more on shutdown.
"""

import asyncio
import logging
import threading
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import insert
from sqlalchemy.orm import Session

from gridhaven.config import Settings
from gridhaven.models import AgentMetric

log = logging.getLogger(__name__)

KEEP_FACTOR = 10


def _aware(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


class MetricBuffer:
    def __init__(self, max_rows: int) -> None:
        self.max_rows = max(1, max_rows)
        self._rows: list[dict[str, Any]] = []
        self._lock = threading.Lock()

    def __len__(self) -> int:
        with self._lock:
            return len(self._rows)

    def add(self, row: dict[str, Any]) -> bool:
        """Append a row; True once the buffer holds `max_rows` or more."""
        with self._lock:
            self._rows.append(row)
            return len(self._rows) >= self.max_rows

    def pending_times(self, agent_id: int) -> set[datetime]:
        with self._lock:
            return {_aware(r["at"]) for r in self._rows if r["agent_id"] == agent_id}

    def flush(self, session: Session) -> int:
        """Write every buffered row in one INSERT and commit. Returns rows written.

        On failure the rows go back to the front of the buffer (at most `max_rows * 10` are
        kept, newest first to survive) and the error is raised.
        """
        with self._lock:
            rows, self._rows = self._rows, []
        if not rows:
            return 0
        try:
            session.execute(insert(AgentMetric), rows)
            session.commit()
        except Exception:
            session.rollback()
            with self._lock:
                merged = rows + self._rows
                self._rows = merged[-self.max_rows * KEEP_FACTOR :]
            raise
        return len(rows)


_buffer: MetricBuffer | None = None
_guard = threading.Lock()


def get_buffer() -> MetricBuffer:
    global _buffer
    with _guard:
        if _buffer is None:
            from gridhaven.config import get_settings

            _buffer = MetricBuffer(get_settings().agent_metric_batch_max)
        return _buffer


def reset_buffer() -> None:
    global _buffer
    with _guard:
        _buffer = None


def flush_pending(session: Session) -> int:
    buf = get_buffer()
    if len(buf) == 0:
        return 0
    return buf.flush(session)


def _flush_once(db_url: str) -> int:
    from gridhaven.db import SessionLocal, get_engine

    with SessionLocal(bind=get_engine(db_url)) as session:
        return flush_pending(session)


def flush_now(settings: Settings) -> int:
    """Synchronous flush in a fresh session (shutdown)."""
    return _flush_once(settings.db_url)


async def flush_loop(settings: Settings) -> None:
    delay = settings.agent_metric_flush_ms / 1000
    while True:
        await asyncio.sleep(delay)
        try:
            await asyncio.to_thread(_flush_once, settings.db_url)
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("agent metric flush failed")
