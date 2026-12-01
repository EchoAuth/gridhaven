import enum
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Index, String
from sqlalchemy.orm import Mapped, mapped_column

from gridhaven.db import Base, utcnow


class EventKind(enum.StrEnum):
    created = "created"
    down = "down"
    up = "up"
    ip_changed = "ip_changed"
    deleted = "deleted"


class NodeEvent(Base):
    __tablename__ = "node_events"
    __table_args__ = (Index("ix_node_events_canvas_id_at", "canvas_id", "at"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    canvas_id: Mapped[int] = mapped_column(
        ForeignKey("canvases.id", ondelete="CASCADE"), index=True
    )
    node_id: Mapped[int | None] = mapped_column(ForeignKey("nodes.id", ondelete="SET NULL"))
    node_label: Mapped[str] = mapped_column(String(120))
    kind: Mapped[str] = mapped_column(String(16))
    detail: Mapped[str | None] = mapped_column(String(255), default=None)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
