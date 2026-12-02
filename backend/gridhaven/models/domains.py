from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from gridhaven.db import Base, TimestampMixin


class Domain(TimestampMixin, Base):
    """A registered domain name on a canvas."""

    __tablename__ = "domains"
    __table_args__ = (UniqueConstraint("canvas_id", "name"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    canvas_id: Mapped[int] = mapped_column(ForeignKey("canvases.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(253))
    registrar: Mapped[str] = mapped_column(String(120), default="")
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    auto_renew: Mapped[bool] = mapped_column(default=False)
    notes: Mapped[str] = mapped_column(Text, default="")


class DnsRecord(TimestampMixin, Base):
    """A DNS record kept by hand for documentation."""

    __tablename__ = "dns_records"

    id: Mapped[int] = mapped_column(primary_key=True)
    domain_id: Mapped[int] = mapped_column(ForeignKey("domains.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(253))
    type: Mapped[str] = mapped_column(String(10))
    value: Mapped[str] = mapped_column(String(1024))
    ttl: Mapped[int | None] = mapped_column(default=None)
    proxied: Mapped[bool] = mapped_column(default=False)
    node_id: Mapped[int | None] = mapped_column(
        ForeignKey("nodes.id", ondelete="SET NULL"), default=None
    )
    notes: Mapped[str] = mapped_column(Text, default="")


class Exposure(TimestampMixin, Base):
    """Something reachable from outside: a tunnel hostname or a port forward."""

    __tablename__ = "exposures"
    __table_args__ = (
        CheckConstraint(
            "external_port IS NULL OR external_port BETWEEN 1 AND 65535", name="external_port"
        ),
        CheckConstraint(
            "internal_port IS NULL OR internal_port BETWEEN 1 AND 65535", name="internal_port"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    canvas_id: Mapped[int] = mapped_column(ForeignKey("canvases.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(16))
    hostname: Mapped[str] = mapped_column(String(253), default="")
    external_port: Mapped[int | None] = mapped_column(default=None)
    protocol: Mapped[str] = mapped_column(String(8), default="tcp")
    node_id: Mapped[int | None] = mapped_column(
        ForeignKey("nodes.id", ondelete="SET NULL"), default=None
    )
    internal_port: Mapped[int | None] = mapped_column(default=None)
    intended: Mapped[bool] = mapped_column(default=True)
    source: Mapped[str] = mapped_column(String(16), default="manual")
    notes: Mapped[str] = mapped_column(Text, default="")
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
