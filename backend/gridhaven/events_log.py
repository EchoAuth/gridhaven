"""Per-canvas device lifecycle log. `record` adds a row and never commits."""

from datetime import datetime

from sqlalchemy.orm import Session

from gridhaven.checks import events
from gridhaven.db import utcnow
from gridhaven.models import Node, NodeEvent


def record(
    session: Session,
    node: Node,
    kind: str,
    detail: str | None = None,
    at: datetime | None = None,
) -> NodeEvent:
    event = NodeEvent(
        canvas_id=node.canvas_id,
        node_id=node.id,
        node_label=node.label[:120],
        kind=kind,
        detail=detail[:255] if detail else None,
        at=at or utcnow(),
    )
    session.add(event)
    return event


def ip_change_detail(old: str, new: str) -> str:
    return f"{old or 'none'} -> {new or 'none'}"


def notify(*canvas_ids: int) -> None:
    """Tell SSE listeners; call after the commit that stored the events."""
    for canvas_id in dict.fromkeys(canvas_ids):
        events.publish({"type": "node_event", "canvas_id": canvas_id})
