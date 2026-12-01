from datetime import UTC, datetime
from typing import ClassVar

from pydantic import Field, field_validator, model_validator

from gridhaven.models.check import CheckKind, CheckState
from gridhaven.schemas.canvas import _Base, _Read, _Update


def validate_rules(
    kind: CheckKind,
    target: str,
    port: int | None,
    expect_status: int | None,
    keyword: str | None,
    interval_s: int,
    timeout_s: int,
) -> None:
    if timeout_s >= interval_s:
        raise ValueError("timeout_s must be less than interval_s")
    if kind == CheckKind.tcp:
        if port is None or not 1 <= port <= 65535:
            raise ValueError("tcp checks need a port between 1 and 65535")
    elif port is not None:
        raise ValueError(f"port is only allowed for tcp checks, not {kind.value}")
    if kind == CheckKind.http:
        if not target.startswith(("http://", "https://")):
            raise ValueError("http target must start with http:// or https://")
    elif expect_status is not None or keyword is not None:
        raise ValueError("expect_status and keyword are only allowed for http checks")


class CheckCreate(_Base):
    kind: CheckKind
    target: str = Field(min_length=1, max_length=255)
    port: int | None = None
    expect_status: int | None = Field(default=None, ge=100, le=599)
    keyword: str | None = Field(default=None, min_length=1, max_length=255)
    interval_s: int = Field(default=60, ge=10, le=86400)
    timeout_s: int = Field(default=5, ge=1, le=60)
    enabled: bool = True

    @model_validator(mode="after")
    def _rules(self) -> "CheckCreate":
        validate_rules(
            self.kind,
            self.target,
            self.port,
            self.expect_status,
            self.keyword,
            self.interval_s,
            self.timeout_s,
        )
        return self


class CheckUpdate(_Update):
    NULLABLE: ClassVar[frozenset[str]] = frozenset({"port", "expect_status", "keyword"})

    kind: CheckKind | None = None
    target: str | None = Field(default=None, min_length=1, max_length=255)
    port: int | None = None
    expect_status: int | None = Field(default=None, ge=100, le=599)
    keyword: str | None = Field(default=None, min_length=1, max_length=255)
    interval_s: int | None = Field(default=None, ge=10, le=86400)
    timeout_s: int | None = Field(default=None, ge=1, le=60)
    enabled: bool | None = None


class CheckRead(_Read):
    id: int
    node_id: int
    kind: CheckKind
    target: str
    port: int | None
    expect_status: int | None
    keyword: str | None
    interval_s: int
    timeout_s: int
    enabled: bool
    last_state: CheckState
    last_change_at: datetime | None
    created_at: datetime
    updated_at: datetime

    @field_validator("last_change_at")
    @classmethod
    def _utc_optional(cls, value: datetime | None) -> datetime | None:
        if value is not None and value.tzinfo is None:
            return value.replace(tzinfo=UTC)
        return value


class CheckResultRead(_Read):
    id: int
    check_id: int
    at: datetime
    state: CheckState
    latency_ms: float | None
    detail: str

    @field_validator("at")
    @classmethod
    def _utc_at(cls, value: datetime) -> datetime:
        return value.replace(tzinfo=UTC) if value.tzinfo is None else value


class NodeStatus(_Read):
    node_id: int
    state: CheckState
    checks: int
    last_seen: datetime | None = None
    last_change_at: datetime | None = None

    @field_validator("last_seen", "last_change_at")
    @classmethod
    def _utc_optional(cls, value: datetime | None) -> datetime | None:
        if value is not None and value.tzinfo is None:
            return value.replace(tzinfo=UTC)
        return value
