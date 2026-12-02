from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

BackupStatus = Literal["success", "failed", "running", "unknown"]
BackupState = Literal["ok", "warn", "failed", "unknown"]
UpsState = Literal["ok", "warn", "on_battery", "unknown"]
UpdateState = Literal["security", "pending", "ok"]


class _In(BaseModel):
    model_config = ConfigDict(extra="forbid")


class _Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# --- backups -----------------------------------------------------------------------------


class BackupFields(_In):
    name: str = Field(min_length=1, max_length=128)
    tool: str = Field(default="", max_length=64)
    target: str = Field(default="", max_length=255)
    last_run_at: datetime | None = None
    last_status: BackupStatus = "unknown"
    last_size_bytes: int | None = Field(default=None, ge=0)
    max_age_hours: int = Field(default=26, ge=0)
    notes: str = ""


class BackupJobCreate(BackupFields):
    node_id: int


class BackupJobUpdate(_In):
    name: str | None = Field(default=None, min_length=1, max_length=128)
    tool: str | None = Field(default=None, max_length=64)
    target: str | None = Field(default=None, max_length=255)
    last_run_at: datetime | None = None
    last_status: BackupStatus | None = None
    last_size_bytes: int | None = Field(default=None, ge=0)
    max_age_hours: int | None = Field(default=None, ge=0)
    notes: str | None = None


class BackupJobOut(_Out):
    id: int
    node_id: int
    node_label: str = ""
    name: str
    tool: str
    target: str
    last_run_at: datetime | None
    last_status: BackupStatus
    last_size_bytes: int | None
    max_age_hours: int
    source: str
    notes: str
    age_hours: float | None = None
    state: BackupState = "unknown"
    created_at: datetime
    updated_at: datetime


class BackupObservationBatch(_In):
    source: str = Field(max_length=32)
    items: list[BackupFields] = Field(max_length=500)


class BackupNodeSummary(BaseModel):
    node_id: int
    node_label: str
    jobs: int
    newest_success_at: datetime | None
    worst_state: BackupState


# --- ups ---------------------------------------------------------------------------------


class UpsFields(_In):
    name: str = Field(min_length=1, max_length=128)
    load_pct: float | None = Field(default=None, ge=0, le=100)
    runtime_s: int | None = Field(default=None, ge=0)
    battery_pct: float | None = Field(default=None, ge=0, le=100)
    on_battery: bool = False
    observed_at: datetime | None = None
    warn_runtime_s: int = Field(default=600, ge=0)
    notes: str = ""


class UpsCreate(UpsFields):
    node_id: int


class UpsUpdate(_In):
    name: str | None = Field(default=None, min_length=1, max_length=128)
    load_pct: float | None = Field(default=None, ge=0, le=100)
    runtime_s: int | None = Field(default=None, ge=0)
    battery_pct: float | None = Field(default=None, ge=0, le=100)
    on_battery: bool | None = None
    observed_at: datetime | None = None
    warn_runtime_s: int | None = Field(default=None, ge=0)
    notes: str | None = None


class UpsOut(_Out):
    id: int
    node_id: int
    node_label: str = ""
    name: str
    load_pct: float | None
    runtime_s: int | None
    battery_pct: float | None
    on_battery: bool
    observed_at: datetime | None
    warn_runtime_s: int
    source: str
    notes: str
    state: UpsState = "unknown"
    created_at: datetime
    updated_at: datetime


class UpsObservationBatch(_In):
    source: str = Field(max_length=32)
    items: list[UpsFields] = Field(max_length=500)


# --- updates -----------------------------------------------------------------------------


class UpdateFields(_In):
    package: str = Field(min_length=1, max_length=255)
    current_version: str = Field(default="", max_length=128)
    new_version: str = Field(default="", max_length=128)
    security: bool = False
    manager: str = Field(default="", max_length=32)
    observed_at: datetime | None = None
    notes: str = ""


class PendingUpdateCreate(UpdateFields):
    node_id: int


class PendingUpdateUpdate(_In):
    package: str | None = Field(default=None, min_length=1, max_length=255)
    current_version: str | None = Field(default=None, max_length=128)
    new_version: str | None = Field(default=None, max_length=128)
    security: bool | None = None
    manager: str | None = Field(default=None, max_length=32)
    observed_at: datetime | None = None
    notes: str | None = None


class PendingUpdateOut(_Out):
    id: int
    node_id: int
    node_label: str = ""
    package: str
    current_version: str
    new_version: str
    security: bool
    manager: str
    observed_at: datetime | None
    source: str
    notes: str
    created_at: datetime
    updated_at: datetime


class UpdateObservationBatch(_In):
    source: str = Field(max_length=32)
    items: list[UpdateFields] = Field(max_length=500)


class UpdateNodeSummary(BaseModel):
    node_id: int
    node_label: str
    total: int
    security_count: int
    state: UpdateState


class OpsIngestResult(BaseModel):
    created: int
    updated: int
    removed: int = 0
