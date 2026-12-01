import enum
from datetime import datetime
from typing import Any

from sqlalchemy import JSON, DateTime, Enum, ForeignKey, Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from gridhaven.db import Base, TimestampMixin, utcnow


class AlertKind(enum.StrEnum):
    log = "log"
    webhook = "webhook"
    discord = "discord"
    slack = "slack"
    telegram = "telegram"
    ntfy = "ntfy"
    gotify = "gotify"
    smtp = "smtp"


class AlertState(enum.StrEnum):
    open = "open"
    resolved = "resolved"


class AlertRuleScope(enum.StrEnum):
    everything = "everything"
    zone = "zone"
    tag = "tag"
    service = "service"


class AlertMessageKind(enum.StrEnum):
    down = "down"
    recovery = "recovery"
    test = "test"


class AlertMessageStatus(enum.StrEnum):
    pending = "pending"
    sent = "sent"
    failed = "failed"
    cancelled = "cancelled"


def _enum(cls: type[enum.Enum], name: str) -> Enum:
    return Enum(cls, name=name, native_enum=False, create_constraint=False, length=16)


class AlertTarget(TimestampMixin, Base):
    __tablename__ = "alert_targets"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80), unique=True)
    kind: Mapped[AlertKind] = mapped_column(_enum(AlertKind, "alertkind"))
    enabled: Mapped[bool] = mapped_column(default=True)
    config: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    secret: Mapped[str | None] = mapped_column(Text, default=None)


class Alert(TimestampMixin, Base):
    __tablename__ = "alerts"

    id: Mapped[int] = mapped_column(primary_key=True)
    check_id: Mapped[int] = mapped_column(ForeignKey("checks.id", ondelete="CASCADE"), index=True)
    node_id: Mapped[int] = mapped_column(ForeignKey("nodes.id", ondelete="CASCADE"))
    state: Mapped[AlertState] = mapped_column(
        _enum(AlertState, "alertstate"), default=AlertState.open
    )
    opened_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    root_alert_id: Mapped[int | None] = mapped_column(
        ForeignKey("alerts.id", ondelete="SET NULL"), default=None
    )
    alert_count: Mapped[int] = mapped_column(default=1)


class AlertMessage(Base):
    __tablename__ = "alert_messages"
    __table_args__ = (
        Index("ix_alert_messages_status_next_attempt_at", "status", "next_attempt_at"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    alert_id: Mapped[int | None] = mapped_column(
        ForeignKey("alerts.id", ondelete="CASCADE"), default=None
    )
    target_id: Mapped[int] = mapped_column(ForeignKey("alert_targets.id", ondelete="CASCADE"))
    kind: Mapped[AlertMessageKind] = mapped_column(_enum(AlertMessageKind, "alertmessagekind"))
    status: Mapped[AlertMessageStatus] = mapped_column(
        _enum(AlertMessageStatus, "alertmessagestatus"), default=AlertMessageStatus.pending
    )
    attempts: Mapped[int] = mapped_column(default=0)
    next_attempt_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    last_error: Mapped[str] = mapped_column(String(500), default="")
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AlertRule(TimestampMixin, Base):
    __tablename__ = "alert_rules"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80), unique=True)
    enabled: Mapped[bool] = mapped_column(default=True)
    scope: Mapped[AlertRuleScope] = mapped_column(_enum(AlertRuleScope, "alertrulescope"))
    zone_id: Mapped[int | None] = mapped_column(
        ForeignKey("zones.id", ondelete="SET NULL"), default=None
    )
    tag: Mapped[str | None] = mapped_column(String(60), default=None)
    check_id: Mapped[int | None] = mapped_column(
        ForeignKey("checks.id", ondelete="CASCADE"), default=None
    )
    target_ids: Mapped[list[int] | None] = mapped_column(JSON, default=None)
