import enum
from typing import Any

from sqlalchemy import Float, ForeignKey, Index, String
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.types import JSON

from gridhaven.db import Base, TimestampMixin


class SpecSource(enum.StrEnum):
    manual = "manual"
    agent = "agent"
    proxmox = "proxmox"
    snmp = "snmp"


class NodeSpec(TimestampMixin, Base):
    """The hardware actually installed in one node; `sources_json` maps field to SpecSource."""

    __tablename__ = "node_specs"

    node_id: Mapped[int] = mapped_column(
        ForeignKey("nodes.id", ondelete="CASCADE"), primary_key=True
    )
    cpu_model: Mapped[str | None] = mapped_column(String(120), default=None)
    cpu_cores: Mapped[int | None] = mapped_column(default=None)
    cpu_threads: Mapped[int | None] = mapped_column(default=None)
    ram_installed_gb: Mapped[float | None] = mapped_column(Float, default=None)
    ram_slots_total: Mapped[int | None] = mapped_column(default=None)
    ram_slots_free: Mapped[int | None] = mapped_column(default=None)
    sources_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)


class NodeStorage(Base):
    __tablename__ = "node_storage"
    __table_args__ = (Index("ix_node_storage_node_id", "node_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    node_id: Mapped[int] = mapped_column(ForeignKey("nodes.id", ondelete="CASCADE"))
    device: Mapped[str] = mapped_column(String(80))
    kind: Mapped[str] = mapped_column(String(16), default="other")
    size_gb: Mapped[float] = mapped_column(Float)
    health: Mapped[str] = mapped_column(String(16), default="unknown")
    source: Mapped[str] = mapped_column(String(16), default=SpecSource.manual.value)


class NodeNic(Base):
    __tablename__ = "node_nics"
    __table_args__ = (Index("ix_node_nics_node_id", "node_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    node_id: Mapped[int] = mapped_column(ForeignKey("nodes.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(80))
    mac: Mapped[str | None] = mapped_column(String(17), default=None)
    speed_mbps: Mapped[int | None] = mapped_column(default=None)
    source: Mapped[str] = mapped_column(String(16), default=SpecSource.manual.value)
