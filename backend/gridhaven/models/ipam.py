from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from gridhaven.db import Base, TimestampMixin, utcnow


class Vlan(TimestampMixin, Base):
    """A named VLAN id on a canvas."""

    __tablename__ = "vlans"
    __table_args__ = (
        UniqueConstraint("canvas_id", "vid"),
        CheckConstraint("vid BETWEEN 1 AND 4094", name="vid_range"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    canvas_id: Mapped[int] = mapped_column(ForeignKey("canvases.id", ondelete="CASCADE"))
    vid: Mapped[int]
    name: Mapped[str] = mapped_column(String(80), default="")
    notes: Mapped[str] = mapped_column(Text, default="")


class Subnet(TimestampMixin, Base):
    """An IP network on a canvas, optionally tied to a VLAN, with a DHCP range."""

    __tablename__ = "subnets"
    __table_args__ = (UniqueConstraint("canvas_id", "cidr"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    canvas_id: Mapped[int] = mapped_column(ForeignKey("canvases.id", ondelete="CASCADE"))
    cidr: Mapped[str] = mapped_column(String(64))
    name: Mapped[str] = mapped_column(String(80), default="")
    vlan_id: Mapped[int | None] = mapped_column(
        ForeignKey("vlans.id", ondelete="SET NULL"), default=None
    )
    gateway: Mapped[str] = mapped_column(String(64), default="")
    dhcp_start: Mapped[str] = mapped_column(String(64), default="")
    dhcp_end: Mapped[str] = mapped_column(String(64), default="")
    notes: Mapped[str] = mapped_column(Text, default="")


class IpLease(TimestampMixin, Base):
    """A DHCP or manual lease: one IP held by one MAC."""

    __tablename__ = "ip_leases"
    __table_args__ = (UniqueConstraint("canvas_id", "ip", "mac"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    canvas_id: Mapped[int] = mapped_column(ForeignKey("canvases.id", ondelete="CASCADE"))
    ip: Mapped[str] = mapped_column(String(64))
    mac: Mapped[str] = mapped_column(String(32))
    hostname: Mapped[str] = mapped_column(String(255), default="")
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    source: Mapped[str] = mapped_column(String(16), default="dhcp")
    imported_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
