from datetime import UTC, datetime
from typing import Any, ClassVar

from pydantic import BaseModel, Field, field_validator

from gridhaven.models.alert import AlertKind, AlertMessageKind, AlertMessageStatus, AlertState
from gridhaven.schemas.canvas import _Base, _Read, _Update


def _utc(value: datetime | None) -> datetime | None:
    if value is not None and value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value


class TargetSecret(BaseModel):
    url: str = Field(min_length=1, max_length=2000)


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
