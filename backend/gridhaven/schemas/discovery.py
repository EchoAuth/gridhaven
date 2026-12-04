from datetime import UTC, datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, SecretStr, field_validator

from gridhaven.models.canvas import NodeType

Port = Annotated[int, Field(ge=1, le=65535)]


class ScanCreate(BaseModel):
    cidr: str = Field(min_length=1, max_length=64)
    ports: list[Port] = Field(default_factory=list, max_length=64)


class _Read(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    @field_validator("created_at", "updated_at", "started_at", "finished_at", check_fields=False)
    @classmethod
    def _utc(cls, value: datetime | None) -> datetime | None:
        if value is not None and value.tzinfo is None:
            return value.replace(tzinfo=UTC)
        return value


class ScanJobOut(_Read):
    id: int
    cidr: str
    ports: list[int]
    method: str
    status: str
    progress: float
    hosts_found: int
    error: str
    started_at: datetime | None
    finished_at: datetime | None
    created_at: datetime
    updated_at: datetime


class DiscoveredHostOut(_Read):
    id: int
    job_id: int | None
    source: str
    ip: str
    hostname: str
    mac: str
    vendor: str
    open_ports: list[int]
    suggested_type: NodeType
    status: str
    node_id: int | None
    meta: dict[str, Any] = Field(validation_alias="meta_json")
    created_at: datetime
    updated_at: datetime


class AcceptBody(BaseModel):
    canvas_id: int
    zone_id: int | None = None
    type: NodeType | None = None
    label: str | None = Field(default=None, min_length=1, max_length=120)
    x: float | None = None
    y: float | None = None


class BulkBody(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=1000)
    action: Literal["accept", "ignore"]
    canvas_id: int | None = None


class BulkResult(BaseModel):
    accepted: list[int]
    ignored: int
    skipped: int


class ProxmoxImportBody(BaseModel):
    base_url: str = Field(min_length=1, max_length=255, pattern=r"^https?://\S+$")
    token_id: str = Field(min_length=1, max_length=255, pattern=r"^[^@\s]+@[^!\s]+![^\s]+$")
    secret: SecretStr = Field(min_length=1)
    verify_tls: bool = True


class ProxmoxImportResult(BaseModel):
    created: int
    updated: int
    nodes: int
    vms: int
    containers: int
    specs_updated: int = 0
