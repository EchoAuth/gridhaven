from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from gridhaven.db import Base, TimestampMixin


class SnmpConfig(TimestampMixin, Base):
    """Read-only SNMP polling settings for one node. Secrets live encrypted in `secret_enc`."""

    __tablename__ = "snmp_configs"

    id: Mapped[int] = mapped_column(primary_key=True)
    node_id: Mapped[int] = mapped_column(ForeignKey("nodes.id", ondelete="CASCADE"), unique=True)
    enabled: Mapped[bool] = mapped_column(default=True)
    version: Mapped[str] = mapped_column(String(4), default="2c")
    host: Mapped[str] = mapped_column(String(255), default="")
    port: Mapped[int] = mapped_column(default=161)
    interval_s: Mapped[int] = mapped_column(default=300)
    timeout_s: Mapped[float] = mapped_column(default=2.0)
    v3_user: Mapped[str] = mapped_column(String(64), default="")
    v3_auth_proto: Mapped[str] = mapped_column(String(8), default="sha")
    v3_priv_proto: Mapped[str] = mapped_column(String(8), default="aes")
    secret_enc: Mapped[str] = mapped_column(Text, default="")
    last_poll_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    last_ok_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    last_error: Mapped[str] = mapped_column(String(255), default="")
