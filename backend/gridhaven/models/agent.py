from datetime import datetime
from typing import Any

from sqlalchemy import JSON, DateTime, Float, ForeignKey, Index, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from gridhaven.db import Base, TimestampMixin, utcnow


class EnrolmentKey(TimestampMixin, Base):
    """Reusable secret many hosts enrol with; each host gets its own agent token."""

    __tablename__ = "enrolment_keys"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    key_hash: Mapped[str] = mapped_column(String(64), unique=True)
    prefix: Mapped[str] = mapped_column(String(8))
    canvas_id: Mapped[int | None] = mapped_column(
        ForeignKey("canvases.id", ondelete="SET NULL"), default=None
    )
    tags: Mapped[list[str]] = mapped_column(JSON, default=list)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    max_uses: Mapped[int | None] = mapped_column(default=None)
    uses: Mapped[int] = mapped_column(default=0)
    revoked: Mapped[bool] = mapped_column(default=False)
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)


class AgentToken(TimestampMixin, Base):
    """Bearer secret an agent enrolls with. Only the hash is stored."""

    __tablename__ = "agent_tokens"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    prefix: Mapped[str] = mapped_column(String(8))
    canvas_id: Mapped[int | None] = mapped_column(
        ForeignKey("canvases.id", ondelete="SET NULL"), default=None
    )
    tags: Mapped[list[str]] = mapped_column(JSON, default=list)
    enrolment_key_id: Mapped[int | None] = mapped_column(
        ForeignKey("enrolment_keys.id", ondelete="SET NULL"), default=None
    )
    revoked: Mapped[bool] = mapped_column(default=False)
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)


class Agent(Base):
    __tablename__ = "agents"

    id: Mapped[int] = mapped_column(primary_key=True)
    token_id: Mapped[int] = mapped_column(
        ForeignKey("agent_tokens.id", ondelete="CASCADE"), unique=True
    )
    agent_uid: Mapped[str] = mapped_column(String(64))
    machine_id: Mapped[str] = mapped_column(String(64), default="")
    name: Mapped[str] = mapped_column(String(120))
    hostname: Mapped[str] = mapped_column(String(255), default="")
    os: Mapped[str] = mapped_column(String(120), default="")
    kernel: Mapped[str] = mapped_column(String(120), default="")
    version: Mapped[str] = mapped_column(String(32), default="")
    interval_s: Mapped[int] = mapped_column(default=30)
    node_id: Mapped[int | None] = mapped_column(
        ForeignKey("nodes.id", ondelete="SET NULL"), default=None
    )
    check_id: Mapped[int | None] = mapped_column(
        ForeignKey("checks.id", ondelete="SET NULL"), default=None
    )
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    last_report_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, default=None)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AgentMetric(Base):
    __tablename__ = "agent_metrics"
    __table_args__ = (Index("ix_agent_metrics_agent_id_at", "agent_id", "at"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    agent_id: Mapped[int] = mapped_column(ForeignKey("agents.id", ondelete="CASCADE"))
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    cpu_pct: Mapped[float | None] = mapped_column(Float, default=None)
    load1: Mapped[float | None] = mapped_column(Float, default=None)
    mem_pct: Mapped[float | None] = mapped_column(Float, default=None)
    swap_pct: Mapped[float | None] = mapped_column(Float, default=None)
    uptime_s: Mapped[int | None] = mapped_column(default=None)
    net_rx_bps: Mapped[float | None] = mapped_column(Float, default=None)
    net_tx_bps: Mapped[float | None] = mapped_column(Float, default=None)
    disks_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    public_ip: Mapped[str] = mapped_column(String(64), default="")


class AgentMetricRollup(Base):
    """Avg and max of the raw samples in one complete 5 min or 1 h UTC bucket."""

    __tablename__ = "agent_metric_rollups"
    __table_args__ = (UniqueConstraint("agent_id", "bucket_s", "at", name="uq_agent_rollup"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    agent_id: Mapped[int] = mapped_column(ForeignKey("agents.id", ondelete="CASCADE"))
    bucket_s: Mapped[int] = mapped_column()
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    samples: Mapped[int] = mapped_column(default=0)
    cpu_avg: Mapped[float | None] = mapped_column(Float, default=None)
    cpu_max: Mapped[float | None] = mapped_column(Float, default=None)
    mem_avg: Mapped[float | None] = mapped_column(Float, default=None)
    mem_max: Mapped[float | None] = mapped_column(Float, default=None)
    load1_avg: Mapped[float | None] = mapped_column(Float, default=None)
    load1_max: Mapped[float | None] = mapped_column(Float, default=None)
    net_rx_avg: Mapped[float | None] = mapped_column(Float, default=None)
    net_rx_max: Mapped[float | None] = mapped_column(Float, default=None)
    net_tx_avg: Mapped[float | None] = mapped_column(Float, default=None)
    net_tx_max: Mapped[float | None] = mapped_column(Float, default=None)
