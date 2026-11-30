from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, Float, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.types import JSON

from gridhaven.db import Base, TimestampMixin
from gridhaven.models.canvas import NodeType, _enum


class ScanJob(TimestampMixin, Base):
    __tablename__ = "scan_jobs"

    id: Mapped[int] = mapped_column(primary_key=True)
    cidr: Mapped[str] = mapped_column(String(64))
    ports: Mapped[list[int]] = mapped_column(JSON, default=list)
    method: Mapped[str] = mapped_column(String(16), default="python")
    status: Mapped[str] = mapped_column(String(16), default="queued")
    progress: Mapped[float] = mapped_column(Float, default=0.0)
    hosts_found: Mapped[int] = mapped_column(Integer, default=0)
    error: Mapped[str] = mapped_column(Text, default="")
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)


class DiscoveredHost(TimestampMixin, Base):
    __tablename__ = "discovered_hosts"
    __table_args__ = (Index("ix_discovered_hosts_status", "status"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    job_id: Mapped[int | None] = mapped_column(ForeignKey("scan_jobs.id", ondelete="SET NULL"))
    source: Mapped[str] = mapped_column(String(16), default="scan")
    ip: Mapped[str] = mapped_column(String(64))
    hostname: Mapped[str] = mapped_column(String(255), default="")
    mac: Mapped[str] = mapped_column(String(32), default="")
    vendor: Mapped[str] = mapped_column(String(120), default="")
    open_ports: Mapped[list[int]] = mapped_column(JSON, default=list)
    suggested_type: Mapped[NodeType] = mapped_column(
        _enum(NodeType, "nodetype"), default=NodeType.server
    )
    status: Mapped[str] = mapped_column(String(16), default="pending")
    node_id: Mapped[int | None] = mapped_column(ForeignKey("nodes.id", ondelete="SET NULL"))
    meta_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
