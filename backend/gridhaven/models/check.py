import enum
from datetime import datetime

from sqlalchemy import JSON, CheckConstraint, DateTime, Enum, ForeignKey, Index, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from gridhaven.db import Base, TimestampMixin, utcnow
from gridhaven.models.canvas import Node


class CheckKind(enum.StrEnum):
    icmp = "icmp"
    tcp = "tcp"
    http = "http"
    agent = "agent"  # heartbeat set by agent reports, never probed


class CheckState(enum.StrEnum):
    up = "up"
    down = "down"
    unknown = "unknown"


class Check(TimestampMixin, Base):
    __tablename__ = "checks"
    __table_args__ = (
        CheckConstraint("interval_s >= 10", name="interval_min"),
        Index("uq_checks_node_remote_key", "node_id", "remote_key", unique=True),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    node_id: Mapped[int] = mapped_column(ForeignKey("nodes.id", ondelete="CASCADE"))
    kind: Mapped[CheckKind] = mapped_column(
        Enum(CheckKind, name="checkkind", native_enum=False, create_constraint=False, length=8)
    )
    target: Mapped[str] = mapped_column(String(255))
    port: Mapped[int | None] = mapped_column(default=None)
    expect_status: Mapped[int | None] = mapped_column(default=None)
    keyword: Mapped[str | None] = mapped_column(String(255), default=None)
    interval_s: Mapped[int] = mapped_column(default=60)
    timeout_s: Mapped[int] = mapped_column(default=5)
    enabled: Mapped[bool] = mapped_column(default=True)
    last_state: Mapped[CheckState] = mapped_column(
        Enum(CheckState, name="checkstate", native_enum=False, create_constraint=False, length=8),
        default=CheckState.unknown,
    )
    last_change_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    alert_enabled: Mapped[bool] = mapped_column(default=False)
    alert_threshold: Mapped[int] = mapped_column(default=3)
    alert_recovery: Mapped[bool] = mapped_column(default=True)
    alert_cooldown_s: Mapped[int] = mapped_column(default=900)
    alert_quiet_start: Mapped[str | None] = mapped_column(String(5), default=None)
    alert_quiet_end: Mapped[str | None] = mapped_column(String(5), default=None)
    alert_target_ids: Mapped[list[int] | None] = mapped_column(JSON, default=None)
    fail_count: Mapped[int] = mapped_column(default=0)
    source: Mapped[str] = mapped_column(String(8), default="server", server_default="server")
    remote_key: Mapped[str | None] = mapped_column(String(300), default=None)

    node: Mapped[Node] = relationship(back_populates="checks")


class CheckResult(Base):
    __tablename__ = "check_results"
    __table_args__ = (Index("ix_check_results_check_id_at", "check_id", "at"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    check_id: Mapped[int] = mapped_column(ForeignKey("checks.id", ondelete="CASCADE"))
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    state: Mapped[CheckState] = mapped_column(
        Enum(CheckState, name="checkstate", native_enum=False, create_constraint=False, length=8)
    )
    latency_ms: Mapped[float | None] = mapped_column(default=None)
    detail: Mapped[str] = mapped_column(String(500), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
