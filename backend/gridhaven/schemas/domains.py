import re
from datetime import UTC, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

MAX_INGRESS_BYTES = 256 * 1024
RECORD_TYPES = ("A", "AAAA", "CNAME", "MX", "TXT", "NS", "SRV", "CAA")
ExpiryState = Literal["ok", "warning", "critical", "expired", "unknown"]
ExposureKind = Literal["tunnel", "port_forward", "other"]
Protocol = Literal["tcp", "udp", "http", "https"]
ExposureSource = Literal["manual", "tunnel_ingress", "check"]

_LABEL = re.compile(r"^[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?$")


def _no_null(model: BaseModel, fields: tuple[str, ...]) -> None:
    for field in fields:
        if field in model.model_fields_set and getattr(model, field) is None:
            raise ValueError(f"{field} cannot be null")


def _utc(value: datetime | None) -> datetime | None:
    if value is not None and value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value


def clean_hostname(value: str, *, wildcard: bool = False) -> str:
    """Lowercase, strip one trailing dot, and check every label."""
    name = value.strip().lower().removesuffix(".")
    if not name or len(name) > 253:
        raise ValueError("not a valid hostname")
    labels = name.split(".")
    if wildcard and labels[0] == "*" and len(labels) > 1:
        labels = labels[1:]
    if not all(_LABEL.match(x) for x in labels):
        raise ValueError("not a valid hostname")
    return name


def clean_record_name(value: str) -> str:
    name = value.strip().lower().removesuffix(".")
    if name == "@":
        return name
    if not name or len(name) > 253:
        raise ValueError("not a valid record name")
    labels = name.split(".")
    if not all(x == "*" or _LABEL.match(x) for x in labels):
        raise ValueError("not a valid record name")
    return name


def clean_type(value: str) -> str:
    kind = value.strip().upper()
    if kind not in RECORD_TYPES:
        raise ValueError(f"type must be one of {', '.join(RECORD_TYPES)}")
    return kind


class DomainCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    canvas_id: int
    name: str = Field(min_length=1, max_length=253)
    registrar: str = Field(default="", max_length=120)
    expires_at: datetime | None = None
    auto_renew: bool = False
    notes: str = ""

    _name = field_validator("name")(clean_hostname)
    _utc = field_validator("expires_at")(_utc)


class DomainUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str | None = Field(default=None, min_length=1, max_length=253)
    registrar: str | None = Field(default=None, max_length=120)
    expires_at: datetime | None = None
    auto_renew: bool | None = None
    notes: str | None = None

    @field_validator("name")
    @classmethod
    def _name(cls, value: str | None) -> str | None:
        return None if value is None else clean_hostname(value)

    _utc = field_validator("expires_at")(_utc)

    @model_validator(mode="after")
    def _check(self) -> "DomainUpdate":
        _no_null(self, ("name", "registrar", "auto_renew", "notes"))
        return self


class DomainOut(BaseModel):
    id: int
    canvas_id: int
    name: str
    registrar: str
    expires_at: datetime | None
    auto_renew: bool
    notes: str
    days_left: int | None
    expiry_state: ExpiryState
    record_count: int


class DnsRecordCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(default="@", min_length=1, max_length=253)
    type: str
    value: str = Field(min_length=1, max_length=1024)
    ttl: int | None = Field(default=None, ge=1, le=2147483647)
    proxied: bool = False
    node_id: int | None = None
    notes: str = ""

    _name = field_validator("name")(clean_record_name)
    _type = field_validator("type")(clean_type)


class DnsRecordUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str | None = Field(default=None, min_length=1, max_length=253)
    type: str | None = None
    value: str | None = Field(default=None, min_length=1, max_length=1024)
    ttl: int | None = Field(default=None, ge=1, le=2147483647)
    proxied: bool | None = None
    node_id: int | None = None
    notes: str | None = None

    @field_validator("name")
    @classmethod
    def _name(cls, value: str | None) -> str | None:
        return None if value is None else clean_record_name(value)

    @field_validator("type")
    @classmethod
    def _type(cls, value: str | None) -> str | None:
        return None if value is None else clean_type(value)

    @model_validator(mode="after")
    def _check(self) -> "DnsRecordUpdate":
        _no_null(self, ("name", "type", "value", "proxied", "notes"))
        return self


class DnsRecordOut(BaseModel):
    id: int
    domain_id: int
    name: str
    fqdn: str
    type: str
    value: str
    ttl: int | None
    proxied: bool
    node_id: int | None
    node_label: str | None
    notes: str


class ExposureCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    canvas_id: int
    kind: ExposureKind
    hostname: str = Field(default="", max_length=253)
    external_port: int | None = None
    protocol: Protocol = "tcp"
    node_id: int | None = None
    internal_port: int | None = None
    intended: bool = True
    source: ExposureSource = "manual"
    notes: str = ""
    last_seen_at: datetime | None = None

    _utc = field_validator("last_seen_at")(_utc)

    @field_validator("hostname")
    @classmethod
    def _host(cls, value: str) -> str:
        return clean_hostname(value, wildcard=True) if value else ""


class ExposureUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    kind: ExposureKind | None = None
    hostname: str | None = Field(default=None, max_length=253)
    external_port: int | None = None
    protocol: Protocol | None = None
    node_id: int | None = None
    internal_port: int | None = None
    intended: bool | None = None
    source: ExposureSource | None = None
    notes: str | None = None
    last_seen_at: datetime | None = None

    _utc = field_validator("last_seen_at")(_utc)

    @field_validator("hostname")
    @classmethod
    def _host(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return clean_hostname(value, wildcard=True) if value else ""

    @model_validator(mode="after")
    def _check(self) -> "ExposureUpdate":
        _no_null(self, ("kind", "hostname", "protocol", "intended", "source", "notes"))
        return self


class ExposureOut(BaseModel):
    id: int
    canvas_id: int
    kind: ExposureKind
    hostname: str
    external_port: int | None
    protocol: Protocol
    node_id: int | None
    node_label: str | None
    internal_port: int | None
    intended: bool
    source: ExposureSource
    notes: str
    last_seen_at: datetime | None
    flags: list[str]
    flagged: bool


class IngressImport(BaseModel):
    canvas_id: int
    content: str = Field(max_length=MAX_INGRESS_BYTES)
    dry_run: bool = False

    @field_validator("content")
    @classmethod
    def _size(cls, value: str) -> str:
        if len(value.encode()) > MAX_INGRESS_BYTES:
            raise ValueError("content is larger than 256 KB")
        return value


class IngressError(BaseModel):
    index: int
    message: str


class IngressResult(BaseModel):
    created: int
    unchanged: int
    errors: list[IngressError]
    exposures: list[ExposureOut]


class FromChecksResult(BaseModel):
    created: int
    exposures: list[ExposureOut]
