from datetime import UTC, datetime
from typing import Literal

from pydantic import BaseModel, field_validator

from gridhaven.models.canvas import NodeType
from gridhaven.models.check import CheckKind, CheckState


def _utc(value: datetime | None) -> datetime | None:
    if value is not None and value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value


class UptimeWindow(BaseModel):
    pct: float | None
    samples: int
    coverage_s: int


class ServiceUptime(BaseModel):
    h24: UptimeWindow
    d7: UptimeWindow
    d30: UptimeWindow


class HistoryBucket(BaseModel):
    start: datetime
    state: Literal["up", "down", "none"]


class ServiceRow(BaseModel):
    check_id: int
    node_id: int
    node_name: str
    node_ip: str | None
    node_type: NodeType
    canvas_id: int
    canvas_name: str
    zone_id: int | None
    zone_name: str | None
    kind: CheckKind
    target: str
    port: int | None
    agent: bool = False
    enabled: bool
    alert_enabled: bool
    interval_s: int
    state: CheckState
    last_change_at: datetime | None
    last_at: datetime | None
    last_latency_ms: float | None
    last_detail: str
    uptime: ServiceUptime
    history: list[HistoryBucket]

    @field_validator("last_change_at", "last_at")
    @classmethod
    def _utc_optional(cls, value: datetime | None) -> datetime | None:
        return _utc(value)
