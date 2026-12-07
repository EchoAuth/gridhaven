import ipaddress
import re
from datetime import UTC, datetime
from typing import Annotated, Any, ClassVar, Literal

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)

from gridhaven.models.canvas import LinkKind, NodeType, ZoneKind

_MAC_RE = re.compile(r"^[0-9A-Fa-f]{2}(:[0-9A-Fa-f]{2}){5}$")


def _check_ip(value: str) -> str:
    if value:
        try:
            ipaddress.ip_address(value)
        except ValueError as exc:
            raise ValueError(f"invalid IP address: {value!r}") from exc
    return value


def _check_mac(value: str) -> str:
    if value:
        if not _MAC_RE.match(value):
            raise ValueError("MAC must look like AA:BB:CC:DD:EE:FF")
        return value.upper()
    return value


IpStr = Annotated[str, Field(max_length=64), AfterValidator(_check_ip)]
MacStr = Annotated[str, Field(max_length=32), AfterValidator(_check_mac)]
VlanId = Annotated[int, Field(ge=1, le=4094)]


class _Base(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, protected_namespaces=())


class _Update(_Base):
    """PATCH body: every field optional; an explicit null is only allowed on nullable fields."""

    NULLABLE: ClassVar[frozenset[str]] = frozenset()

    @model_validator(mode="after")
    def _no_null_on_required(self) -> "_Update":
        for name in self.model_fields_set:
            if getattr(self, name) is None and name not in self.NULLABLE:
                raise ValueError(f"{name} cannot be null")
        return self


class _Read(BaseModel):
    model_config = ConfigDict(from_attributes=True, protected_namespaces=())

    @field_validator("created_at", "updated_at", check_fields=False)
    @classmethod
    def _utc(cls, value: datetime) -> datetime:
        # SQLite hands back naive datetimes; everything we store is UTC.
        return value.replace(tzinfo=UTC) if value.tzinfo is None else value


class Viewport(BaseModel):
    x: float = 0
    y: float = 0
    zoom: float = Field(default=1, gt=0)


# ---- Canvas ----


class CanvasCreate(_Base):
    name: str = Field(min_length=1, max_length=80)
    description: str = ""
    is_default: bool = False


class CanvasUpdate(_Update):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    description: str | None = None
    is_default: bool | None = None


class CanvasRead(_Read):
    id: int
    name: str
    description: str
    is_default: bool
    layout_saved: bool
    viewport: Viewport = Field(validation_alias="viewport_json")
    node_count: int = 0
    link_count: int = 0
    created_at: datetime
    updated_at: datetime


# ---- Zone ----


class ZoneCreate(_Base):
    name: str = Field(min_length=1, max_length=80)
    kind: ZoneKind = ZoneKind.zone
    vlan_id: VlanId | None = None
    color: str = Field(default="slate", max_length=32)
    x: float = 0.0
    y: float = 0.0
    width: float = Field(default=400.0, gt=0)
    height: float = Field(default=300.0, gt=0)

    @model_validator(mode="after")
    def _vlan_rule(self) -> "ZoneCreate":
        check_zone_vlan(self.kind, self.vlan_id)
        return self


class ZoneUpdate(_Update):
    NULLABLE: ClassVar[frozenset[str]] = frozenset({"vlan_id"})

    name: str | None = Field(default=None, min_length=1, max_length=80)
    kind: ZoneKind | None = None
    vlan_id: VlanId | None = None
    color: str | None = Field(default=None, max_length=32)
    x: float | None = None
    y: float | None = None
    width: float | None = Field(default=None, gt=0)
    height: float | None = Field(default=None, gt=0)
    collapsed: bool | None = None


class ZoneRead(_Read):
    id: int
    canvas_id: int
    name: str
    kind: ZoneKind
    vlan_id: int | None
    color: str
    x: float
    y: float
    width: float
    height: float
    collapsed: bool = False
    created_at: datetime
    updated_at: datetime


def check_zone_vlan(kind: ZoneKind, vlan_id: int | None) -> None:
    if kind == ZoneKind.vlan and vlan_id is None:
        raise ValueError("vlan_id is required when kind is 'vlan'")
    if kind != ZoneKind.vlan and vlan_id is not None:
        raise ValueError("vlan_id must be null unless kind is 'vlan'")


# ---- Node ----


class NodeCreate(_Base):
    type: NodeType
    label: str = Field(min_length=1, max_length=120)
    hostname: str = Field(default="", max_length=255)
    ip: IpStr = ""
    mac: MacStr = ""
    notes: str = ""
    x: float = 0.0
    y: float = 0.0
    zone_id: int | None = None
    parent_id: int | None = None
    meta: dict[str, Any] = Field(default_factory=dict)
    model_slug: str | None = Field(default=None, max_length=80)


class NodeUpdate(_Update):
    NULLABLE: ClassVar[frozenset[str]] = frozenset({"zone_id", "parent_id", "model_slug"})

    type: NodeType | None = None
    label: str | None = Field(default=None, min_length=1, max_length=120)
    hostname: str | None = Field(default=None, max_length=255)
    ip: IpStr | None = None
    mac: MacStr | None = None
    notes: str | None = None
    x: float | None = None
    y: float | None = None
    zone_id: int | None = None
    parent_id: int | None = None
    meta: dict[str, Any] | None = None
    model_slug: str | None = Field(default=None, max_length=80)


class NodeRead(_Read):
    id: int
    canvas_id: int
    zone_id: int | None
    parent_id: int | None
    type: NodeType
    label: str
    hostname: str
    ip: str
    mac: str
    notes: str
    x: float
    y: float
    meta: dict[str, Any] = Field(validation_alias="meta_json")
    model_slug: str | None = None
    created_at: datetime
    updated_at: datetime


# ---- Link ----


class LinkCreate(_Base):
    source_id: int
    target_id: int
    kind: LinkKind = LinkKind.ethernet
    label: str = Field(default="", max_length=120)
    vlan_id: VlanId | None = None
    speed_mbps: int | None = Field(default=None, gt=0)

    @model_validator(mode="after")
    def _no_self_link(self) -> "LinkCreate":
        if self.source_id == self.target_id:
            raise ValueError("a link cannot connect a node to itself")
        return self


class LinkUpdate(_Update):
    NULLABLE: ClassVar[frozenset[str]] = frozenset({"vlan_id", "speed_mbps"})

    source_id: int | None = None
    target_id: int | None = None
    kind: LinkKind | None = None
    label: str | None = Field(default=None, max_length=120)
    vlan_id: VlanId | None = None
    speed_mbps: int | None = Field(default=None, gt=0)


class LinkRead(_Read):
    id: int
    canvas_id: int
    source_id: int
    target_id: int
    kind: LinkKind
    label: str
    vlan_id: int | None
    speed_mbps: int | None
    bond_id: int | None = None
    member_count: int = 0
    created_at: datetime
    updated_at: datetime


# ---- Detail and layout ----


class CanvasDetail(CanvasRead):
    zones: list[ZoneRead] = []
    nodes: list[NodeRead] = []
    links: list[LinkRead] = []


class LayoutNode(BaseModel):
    """zone_id: omitted = unchanged, null = remove from zone."""

    id: int
    x: float
    y: float
    zone_id: int | None = None


class LayoutZone(BaseModel):
    id: int
    x: float
    y: float
    # 0 means "not arranged yet" (the demo seed); the client lays such zones out on first open.
    width: float = Field(ge=0)
    height: float = Field(ge=0)
    collapsed: bool | None = None


class Layout(BaseModel):
    viewport: Viewport
    nodes: list[LayoutNode] = []
    zones: list[LayoutZone] = []


class LayoutFile(BaseModel):
    format: Literal["gridhaven.layout"]
    version: Literal[1]
    canvas_id: int
    canvas_name: str
    exported_at: datetime
    layout: Layout
