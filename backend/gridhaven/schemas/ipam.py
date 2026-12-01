from datetime import UTC, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from gridhaven.ipam.calc import parse_network

MAX_IMPORT_BYTES = 1024 * 1024
ConflictKind = Literal["duplicate_node_ip", "lease_mac_mismatch", "lease_duplicate_ip"]
LeaseFormat = Literal["dnsmasq", "isc", "csv"]


def _no_null(model: BaseModel, fields: tuple[str, ...]) -> None:
    for field in fields:
        if field in model.model_fields_set and getattr(model, field) is None:
            raise ValueError(f"{field} cannot be null")


def _utc(value: datetime | None) -> datetime | None:
    if value is not None and value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value


def _cidr(value: str | None) -> str | None:
    if value is None:
        return None
    net = parse_network(value)
    if net is None:
        raise ValueError("not a valid CIDR network")
    return str(net)


class VlanCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    canvas_id: int
    vid: int = Field(ge=1, le=4094)
    name: str = Field(default="", max_length=80)
    notes: str = ""


class VlanUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    vid: int | None = Field(default=None, ge=1, le=4094)
    name: str | None = Field(default=None, max_length=80)
    notes: str | None = None

    @model_validator(mode="after")
    def _check(self) -> "VlanUpdate":
        _no_null(self, ("vid", "name", "notes"))
        return self


class VlanOut(BaseModel):
    id: int
    canvas_id: int
    vid: int
    name: str
    notes: str
    subnet_count: int


class SubnetCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    canvas_id: int
    cidr: str = Field(min_length=1, max_length=64)
    name: str = Field(default="", max_length=80)
    vlan_id: int | None = None
    gateway: str = Field(default="", max_length=64)
    dhcp_start: str = Field(default="", max_length=64)
    dhcp_end: str = Field(default="", max_length=64)
    notes: str = ""

    @field_validator("cidr")
    @classmethod
    def _norm(cls, value: str) -> str:
        return _cidr(value) or value


class SubnetUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    cidr: str | None = Field(default=None, min_length=1, max_length=64)
    name: str | None = Field(default=None, max_length=80)
    vlan_id: int | None = None
    gateway: str | None = Field(default=None, max_length=64)
    dhcp_start: str | None = Field(default=None, max_length=64)
    dhcp_end: str | None = Field(default=None, max_length=64)
    notes: str | None = None

    @field_validator("cidr")
    @classmethod
    def _norm(cls, value: str | None) -> str | None:
        return _cidr(value)

    @model_validator(mode="after")
    def _check(self) -> "SubnetUpdate":
        _no_null(self, ("cidr", "name", "gateway", "dhcp_start", "dhcp_end", "notes"))
        return self


class SubnetOut(BaseModel):
    id: int
    canvas_id: int
    cidr: str
    name: str
    vlan_id: int | None
    vlan_vid: int | None
    gateway: str
    dhcp_start: str
    dhcp_end: str
    notes: str
    size: int
    used: int
    free: int
    utilisation: float
    conflict_count: int


class AddressOut(BaseModel):
    ip: str
    node_id: int | None
    node_label: str | None
    node_type: str | None
    mac: str | None
    lease_hostname: str | None
    lease_expires_at: datetime | None
    lease_source: str | None
    in_dhcp_range: bool
    is_gateway: bool
    conflict: bool

    @field_validator("lease_expires_at")
    @classmethod
    def _tz(cls, value: datetime | None) -> datetime | None:
        return _utc(value)


class ConflictOut(BaseModel):
    ip: str
    kind: ConflictKind
    node_ids: list[int]
    macs: list[str]
    detail: str


class LeaseOut(BaseModel):
    id: int
    canvas_id: int
    ip: str
    mac: str
    hostname: str
    expires_at: datetime | None
    source: str
    imported_at: datetime

    @field_validator("expires_at", "imported_at")
    @classmethod
    def _tz(cls, value: datetime | None) -> datetime | None:
        return _utc(value)


class LeaseImport(BaseModel):
    canvas_id: int
    format: LeaseFormat
    content: str
    dry_run: bool = False

    @field_validator("content")
    @classmethod
    def _size(cls, value: str) -> str:
        if len(value.encode("utf-8")) > MAX_IMPORT_BYTES:
            raise ValueError("content is larger than 1 MB")
        return value


class LeaseImportError(BaseModel):
    line: int
    message: str


class LeaseImportResult(BaseModel):
    created: int
    updated: int
    unchanged: int
    errors: list[LeaseImportError]
    leases: list[LeaseOut]
