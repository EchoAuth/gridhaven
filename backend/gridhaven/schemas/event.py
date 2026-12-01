from datetime import UTC, datetime

from pydantic import BaseModel, ConfigDict, field_validator


class NodeEventRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    node_id: int | None
    node_label: str
    kind: str
    detail: str | None
    at: datetime

    @field_validator("at")
    @classmethod
    def _utc_at(cls, value: datetime) -> datetime:
        return value.replace(tzinfo=UTC) if value.tzinfo is None else value


class CanvasSummary(BaseModel):
    nodes: int
    up: int
    down: int
    degraded: int
    unknown: int
    links: int
    last_scan_at: datetime | None
    last_scan_cidr: str | None

    @field_validator("last_scan_at")
    @classmethod
    def _utc_scan(cls, value: datetime | None) -> datetime | None:
        if value is not None and value.tzinfo is None:
            return value.replace(tzinfo=UTC)
        return value
