import enum
from datetime import datetime

from sqlalchemy import DateTime, Enum, ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.types import JSON

from gridhaven.db import Base, TimestampMixin, utcnow


class PortSource(enum.StrEnum):
    manual = "manual"
    cable = "cable"
    lldp = "lldp"
    cdp = "cdp"
    snmp = "snmp"
    mac = "mac"
    arp = "arp"


class PortState(enum.StrEnum):
    up = "up"
    down = "down"
    disabled = "disabled"
    unknown = "unknown"


def _enum(cls: type[enum.Enum], name: str) -> Enum:
    return Enum(cls, name=name, native_enum=False, create_constraint=False, length=16)


class NodePort(TimestampMixin, Base):
    """One observation of one port of a node from one source."""

    __tablename__ = "node_ports"
    __table_args__ = (
        UniqueConstraint("node_id", "group_id", "number", "source", name="uq_node_ports_obs"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    node_id: Mapped[int] = mapped_column(ForeignKey("nodes.id", ondelete="CASCADE"), index=True)
    group_id: Mapped[str] = mapped_column(String(32))
    number: Mapped[int]
    source: Mapped[PortSource] = mapped_column(
        _enum(PortSource, "portsource"), default=PortSource.manual
    )
    state: Mapped[PortState] = mapped_column(
        _enum(PortState, "portstate"), default=PortState.unknown
    )
    speed_mbps: Mapped[int | None] = mapped_column(default=None)
    poe_watts: Mapped[float | None] = mapped_column(default=None)
    vlan_id: Mapped[int | None] = mapped_column(default=None)
    tagged_vlans: Mapped[list[int]] = mapped_column(JSON, default=list)
    description: Mapped[str] = mapped_column(String(120), default="")
    connected_node_id: Mapped[int | None] = mapped_column(
        ForeignKey("nodes.id", ondelete="SET NULL"), default=None
    )
    connected_port_key: Mapped[str | None] = mapped_column(String(48), default=None)
    mac: Mapped[str] = mapped_column(String(32), default="")
    remote_chassis_id: Mapped[str] = mapped_column(String(64), default="")
    remote_port_id: Mapped[str] = mapped_column(String(64), default="")
    remote_name: Mapped[str] = mapped_column(String(255), default="")
    remote_ip: Mapped[str] = mapped_column(String(64), default="")
    remote_macs: Mapped[list[str]] = mapped_column(JSON, default=list)
    observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
