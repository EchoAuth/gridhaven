from datetime import UTC, datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from gridhaven.models.health import HealthKind, HealthState


class CertData(BaseModel):
    expires_at: datetime
    issuer: str | None = None
    subject: str | None = None


class PoolData(BaseModel):
    used_pct: float = Field(ge=0, le=100)
    status: Literal["online", "degraded", "faulted"]
    last_scrub_at: datetime | None = None


class PsuData(BaseModel):
    status: Literal["ok", "failed", "absent"]
    watts: float | None = None


class SensorData(BaseModel):
    type: Literal["temp", "fan"]
    value: float
    unit: str


class DiskData(BaseModel):
    smart: Literal["passed", "failed", "unknown"]
    wear_pct: float | None = Field(default=None, ge=0, le=100)
    reallocated: int | None = Field(default=None, ge=0)
    temp_c: float | None = None


class ContainerData(BaseModel):
    health: Literal["healthy", "unhealthy", "starting", "none"]
    status: str | None = None


DATA_SCHEMAS: dict[HealthKind, type[BaseModel]] = {
    HealthKind.cert: CertData,
    HealthKind.pool: PoolData,
    HealthKind.psu: PsuData,
    HealthKind.sensor: SensorData,
    HealthKind.disk: DiskData,
    HealthKind.container: ContainerData,
}


def _utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value


class HealthItemCreate(BaseModel):
    node_id: int
    kind: HealthKind
    name: str = Field(min_length=1, max_length=128)
    data: dict[str, Any]
    warn_override: float | None = None
    crit_override: float | None = None


class HealthItemUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=128)
    data: dict[str, Any] | None = None
    warn_override: float | None = None
    crit_override: float | None = None


class HealthItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    node_id: int
    kind: HealthKind
    name: str
    source: str
    data: dict[str, Any]
    state: HealthState
    detail: str
    observed_at: datetime | None
    warn_override: float | None
    crit_override: float | None
    updated_at: datetime

    @field_validator("observed_at", "updated_at")
    @classmethod
    def _aware(cls, value: datetime | None) -> datetime | None:
        return _utc(value)


class HealthCounts(BaseModel):
    ok: int = 0
    warn: int = 0
    degraded: int = 0
    unknown: int = 0


class HealthDeviceGroup(BaseModel):
    node_id: int
    node_name: str
    node_type: str
    canvas_id: int
    canvas_name: str
    state: HealthState
    counts: HealthCounts
    items: list[HealthItemOut]


class HealthObservationIn(BaseModel):
    kind: HealthKind
    name: str = Field(min_length=1, max_length=128)
    data: dict[str, Any]
    observed_at: datetime | None = None


class HealthObservationBatch(BaseModel):
    source: str = Field(min_length=1, max_length=32)
    items: list[HealthObservationIn] = Field(max_length=500)


class HealthIngestResult(BaseModel):
    created: int
    updated: int
