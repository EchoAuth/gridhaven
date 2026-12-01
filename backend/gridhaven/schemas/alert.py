from datetime import UTC, datetime
from typing import Any, ClassVar, Literal

from pydantic import BaseModel, Field, field_validator

from gridhaven.models.alert import (
    AlertKind,
    AlertMessageKind,
    AlertMessageStatus,
    AlertRuleScope,
    AlertState,
)
from gridhaven.schemas.canvas import _Base, _Read, _Update


def _utc(value: datetime | None) -> datetime | None:
    if value is not None and value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value


class TargetSecret(BaseModel):
    url: str | None = Field(default=None, min_length=1, max_length=2000)
    token: str | None = Field(default=None, min_length=1, max_length=2000)
    password: str | None = Field(default=None, min_length=1, max_length=2000)


class KindRule(BaseModel):
    """What a target kind accepts. Config is stored plain, the secret is encrypted."""

    config_required: tuple[str, ...] = ()
    config_optional: tuple[str, ...] = ()
    secret_required: tuple[str, ...] = ()
    secret_optional: tuple[str, ...] = ()


KIND_RULES: dict[AlertKind, KindRule] = {
    AlertKind.discord: KindRule(config_optional=("username",), secret_required=("url",)),
    AlertKind.slack: KindRule(secret_required=("url",)),
    AlertKind.telegram: KindRule(config_required=("chat_id",), secret_required=("token",)),
    AlertKind.ntfy: KindRule(
        config_required=("topic",),
        config_optional=("server", "priority"),
        secret_optional=("token",),
    ),
    AlertKind.gotify: KindRule(
        config_required=("server",), config_optional=("priority",), secret_required=("token",)
    ),
    AlertKind.smtp: KindRule(
        config_required=("host", "port", "from_addr", "to_addrs"),
        config_optional=("username", "tls"),
        secret_optional=("password",),
    ),
}


class AlertTargetCreate(_Base):
    name: str = Field(min_length=1, max_length=80)
    kind: AlertKind
    enabled: bool = True
    config: dict[str, Any] = Field(default_factory=dict)
    secret: TargetSecret | None = None


class AlertTargetUpdate(_Update):
    NULLABLE: ClassVar[frozenset[str]] = frozenset()

    name: str | None = Field(default=None, min_length=1, max_length=80)
    enabled: bool | None = None
    config: dict[str, Any] | None = None
    secret: TargetSecret | None = None


class AlertTargetRead(_Read):
    id: int
    name: str
    kind: AlertKind
    enabled: bool
    config: dict[str, Any]
    secret_set: bool
    created_at: datetime

    @field_validator("created_at")
    @classmethod
    def _created(cls, value: datetime) -> datetime:
        return _utc(value)  # type: ignore[return-value]


class AlertTargetTest(BaseModel):
    status: str
    detail: str
    target_id: int | None = None
    target_name: str | None = None


class AlertRow(BaseModel):
    id: int
    check_id: int
    node_id: int
    node_label: str
    check_label: str
    state: AlertState
    opened_at: datetime
    resolved_at: datetime | None
    duration_s: int
    root_alert_id: int | None
    folded_count: int
    alert_count: int
    message_status: AlertMessageStatus | None

    @field_validator("opened_at", "resolved_at")
    @classmethod
    def _aware(cls, value: datetime | None) -> datetime | None:
        return _utc(value)


class AlertMessageRead(BaseModel):
    id: int
    target_name: str
    kind: AlertMessageKind
    status: AlertMessageStatus
    attempts: int
    last_error: str
    sent_at: datetime | None

    @field_validator("sent_at")
    @classmethod
    def _aware(cls, value: datetime | None) -> datetime | None:
        return _utc(value)


class AlertDetail(AlertRow):
    children: list[AlertRow]
    messages: list[AlertMessageRead]


class AlertSummary(BaseModel):
    services_with_alerts: int
    services_total: int
    open: int
    targets_enabled: int
    master_enabled: bool


class AlertRuleCreate(_Base):
    name: str = Field(min_length=1, max_length=80)
    enabled: bool = True
    scope: AlertRuleScope
    zone_id: int | None = None
    tag: str | None = Field(default=None, max_length=60)
    check_id: int | None = None
    target_ids: list[int] | None = None


class AlertRuleUpdate(_Update):
    NULLABLE: ClassVar[frozenset[str]] = frozenset({"zone_id", "tag", "check_id", "target_ids"})

    name: str | None = Field(default=None, min_length=1, max_length=80)
    enabled: bool | None = None
    scope: AlertRuleScope | None = None
    zone_id: int | None = None
    tag: str | None = Field(default=None, max_length=60)
    check_id: int | None = None
    target_ids: list[int] | None = None


class AlertRuleRead(_Read):
    id: int
    name: str
    enabled: bool
    scope: AlertRuleScope
    zone_id: int | None
    tag: str | None
    check_id: int | None
    target_ids: list[int] | None
    created_at: datetime

    @field_validator("created_at")
    @classmethod
    def _created(cls, value: datetime) -> datetime:
        return _utc(value)  # type: ignore[return-value]


class AlertBulkSwitch(_Base):
    enabled: bool
    check_ids: list[int] | None = None
    zone_id: int | None = None
    tag: str | None = Field(default=None, min_length=1, max_length=60)
    canvas_id: int | None = None


class AlertBulkResult(BaseModel):
    updated: int
    check_ids: list[int]


class AlertMaster(BaseModel):
    enabled: bool
    source: Literal["setting", "env"]


class AlertMasterSet(_Base):
    enabled: bool
