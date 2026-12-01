from datetime import UTC, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from gridhaven.schemas.port import IngestResult

AuthProto = Literal["none", "sha", "sha256"]
PrivProto = Literal["none", "aes", "aes256"]


class SnmpConfigIn(BaseModel):
    enabled: bool = True
    version: Literal["2c", "3"]
    host: str = Field(default="", max_length=255)
    port: int = Field(default=161, ge=1, le=65535)
    interval_s: int = Field(default=300, ge=60, le=86400)
    timeout_s: float = Field(default=2.0, ge=0.5, le=30)
    community: str | None = Field(default=None, max_length=64)
    v3_user: str | None = Field(default=None, max_length=64)
    v3_auth_proto: AuthProto = "sha"
    v3_auth_key: str | None = Field(default=None, min_length=8, max_length=64)
    v3_priv_proto: PrivProto = "aes"
    v3_priv_key: str | None = Field(default=None, min_length=8, max_length=64)

    @field_validator("host")
    @classmethod
    def _host(cls, value: str) -> str:
        return value.strip()


class SnmpConfigOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    node_id: int
    enabled: bool
    version: str
    host: str
    port: int
    interval_s: int
    timeout_s: float
    v3_user: str
    v3_auth_proto: str
    v3_priv_proto: str
    has_secret: bool = False
    last_poll_at: datetime | None
    last_ok_at: datetime | None
    last_error: str

    @field_validator("last_poll_at", "last_ok_at")
    @classmethod
    def _utc(cls, value: datetime | None) -> datetime | None:
        if value is not None and value.tzinfo is None:
            return value.replace(tzinfo=UTC)
        return value


class SnmpTestResult(BaseModel):
    ok: bool
    sys_name: str = ""
    sys_descr: str = ""
    interfaces: int = 0
    error: str = ""


class PollResult(BaseModel):
    ok: bool
    error: str = ""
    ports_matched: int = 0
    ports_unmatched: list[str] = []
    snmp: IngestResult | None = None
    lldp: IngestResult | None = None
    mac: IngestResult | None = None
