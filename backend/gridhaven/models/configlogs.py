from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from gridhaven.db import Base, TimestampMixin


class ConfigSnapshot(TimestampMixin, Base):
    """One stored copy of a device config, deduped by content hash."""

    __tablename__ = "config_snapshots"
    __table_args__ = (
        Index("ix_config_snapshots_node_name_created", "node_id", "name", "created_at"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    node_id: Mapped[int] = mapped_column(ForeignKey("nodes.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(128), default="running")
    content: Mapped[str] = mapped_column(Text)
    sha256: Mapped[str] = mapped_column(String(64))
    size_bytes: Mapped[int]
    source: Mapped[str] = mapped_column(String(32), default="manual")
    notes: Mapped[str] = mapped_column(Text, default="")


class LogEntry(Base):
    """One syslog or journal line from a device."""

    __tablename__ = "log_entries"
    __table_args__ = (Index("ix_log_entries_node_ts", "node_id", "ts"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    node_id: Mapped[int] = mapped_column(ForeignKey("nodes.id", ondelete="CASCADE"))
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    severity: Mapped[int] = mapped_column(default=6)
    facility: Mapped[str] = mapped_column(String(32), default="")
    app: Mapped[str] = mapped_column(String(64), default="")
    host: Mapped[str] = mapped_column(String(255), default="")
    message: Mapped[str] = mapped_column(Text)
    source: Mapped[str] = mapped_column(String(32), default="manual")
