from datetime import datetime

from sqlalchemy import BigInteger, DateTime, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from gridhaven.db import Base, TimestampMixin


class BackupJob(TimestampMixin, Base):
    """The last known run of one backup job on a device."""

    __tablename__ = "backup_jobs"
    __table_args__ = (UniqueConstraint("node_id", "name", "source"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    node_id: Mapped[int] = mapped_column(ForeignKey("nodes.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(128))
    tool: Mapped[str] = mapped_column(String(64), default="")
    target: Mapped[str] = mapped_column(String(255), default="")
    last_run_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    last_status: Mapped[str] = mapped_column(String(16), default="unknown")
    last_size_bytes: Mapped[int | None] = mapped_column(BigInteger, default=None)
    max_age_hours: Mapped[int] = mapped_column(default=26)
    source: Mapped[str] = mapped_column(String(32), default="manual")
    notes: Mapped[str] = mapped_column(Text, default="")


class UpsDevice(TimestampMixin, Base):
    """A UPS and its last reading."""

    __tablename__ = "ups_devices"
    __table_args__ = (UniqueConstraint("node_id", "name", "source"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    node_id: Mapped[int] = mapped_column(ForeignKey("nodes.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(128))
    load_pct: Mapped[float | None] = mapped_column(default=None)
    runtime_s: Mapped[int | None] = mapped_column(default=None)
    battery_pct: Mapped[float | None] = mapped_column(default=None)
    on_battery: Mapped[bool] = mapped_column(default=False)
    observed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    warn_runtime_s: Mapped[int] = mapped_column(default=600)
    source: Mapped[str] = mapped_column(String(32), default="manual")
    notes: Mapped[str] = mapped_column(Text, default="")


class PendingUpdate(TimestampMixin, Base):
    """One package or image waiting for an update on a device."""

    __tablename__ = "pending_updates"
    __table_args__ = (UniqueConstraint("node_id", "package", "manager", "source"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    node_id: Mapped[int] = mapped_column(ForeignKey("nodes.id", ondelete="CASCADE"), index=True)
    package: Mapped[str] = mapped_column(String(255))
    current_version: Mapped[str] = mapped_column(String(128), default="")
    new_version: Mapped[str] = mapped_column(String(128), default="")
    security: Mapped[bool] = mapped_column(default=False)
    manager: Mapped[str] = mapped_column(String(32), default="")
    observed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    source: Mapped[str] = mapped_column(String(32), default="manual")
    notes: Mapped[str] = mapped_column(Text, default="")
