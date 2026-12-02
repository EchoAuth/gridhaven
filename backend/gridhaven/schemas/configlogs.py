from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator


class _In(BaseModel):
    model_config = ConfigDict(extra="forbid")


class _Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# --- configs -----------------------------------------------------------------------------


class ConfigSnapshotCreate(_In):
    name: str = Field(default="running", min_length=1, max_length=128)
    content: str
    notes: str = ""
    source: str = Field(default="manual", min_length=1, max_length=32)


class ConfigSnapshotUpdate(_In):
    name: str | None = Field(default=None, min_length=1, max_length=128)
    notes: str | None = None


class ConfigSnapshotOut(_Out):
    id: int
    node_id: int
    node_label: str = ""
    name: str
    sha256: str
    size_bytes: int
    source: str
    notes: str
    created_at: datetime


class ConfigSnapshotDetail(ConfigSnapshotOut):
    content: str


class ConfigCreateResult(BaseModel):
    snapshot: ConfigSnapshotOut
    created: bool


class ConfigDiff(BaseModel):
    a: ConfigSnapshotOut
    b: ConfigSnapshotOut
    diff: str
    added: int
    removed: int
    identical: bool


# --- logs --------------------------------------------------------------------------------


class LogLine(_In):
    ts: datetime | None = None
    severity: int = Field(default=6, ge=0, le=7)
    facility: str = Field(default="", max_length=32)
    app: str = Field(default="", max_length=64)
    host: str = Field(default="", max_length=255)
    message: str = Field(min_length=1)

    @field_validator("message", mode="before")
    @classmethod
    def _strip(cls, v: object) -> object:
        return v.strip() if isinstance(v, str) else v


class LogBatch(_In):
    source: str = Field(max_length=32)
    entries: list[LogLine] = Field(max_length=2000)


class LogEntryOut(_Out):
    id: int
    node_id: int
    node_label: str = ""
    ts: datetime
    received_at: datetime
    severity: int
    facility: str
    app: str
    host: str
    message: str
    source: str


class LogIngestResult(BaseModel):
    accepted: int
    pruned: int
