import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9-]{1,79}$")
MAX_PORTS = 96

Kind = Literal["switch", "router", "firewall", "ap", "patch_panel", "nas", "server", "mini_pc"]
PortType = Literal["rj45", "sfp", "sfp_plus", "sfp28", "qsfp", "console", "mgmt", "usb"]
Numbering = Literal["sequential", "odd_top"]

KINDS: tuple[str, ...] = Kind.__args__  # type: ignore[attr-defined]


def parse_poe(spec: str, start: int, count: int) -> set[int]:
    """Parse a range list like "1-4,7" into port numbers; raise ValueError when invalid."""
    spec = spec.strip()
    if not spec:
        return set()
    first, last = start, start + count - 1
    seen: set[int] = set()
    for part in spec.split(","):
        part = part.strip()
        m = re.fullmatch(r"(\d+)(?:\s*-\s*(\d+))?", part)
        if not m:
            raise ValueError(f"invalid PoE range {part!r}")
        lo = int(m.group(1))
        hi = int(m.group(2)) if m.group(2) else lo
        if lo > hi:
            raise ValueError(f"PoE range {part!r} is backwards")
        if lo < first or hi > last:
            raise ValueError(f"PoE range {part!r} lies outside ports {first}-{last}")
        span = set(range(lo, hi + 1))
        if span & seen:
            raise ValueError(f"PoE ranges overlap at {part!r}")
        seen |= span
    return seen


class PortGroup(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9][a-z0-9_-]{0,31}$")
    type: PortType
    count: int = Field(ge=1, le=MAX_PORTS)
    start: int = Field(default=1, ge=0, le=999)
    rows: int = Field(default=1, ge=1, le=4)
    numbering: Numbering = "sequential"
    speed_mbps: int | None = Field(default=None, gt=0)
    poe: str = Field(default="", max_length=120)

    @model_validator(mode="after")
    def _poe_in_range(self) -> "PortGroup":
        parse_poe(self.poe, self.start, self.count)
        return self


FormFactor = Literal[
    "tiny", "micro", "mini", "sff", "desktop", "tower", "1u", "2u", "4u",
    "desktop_switch", "rack_switch",
]  # fmt: skip
PowerType = Literal["adapter", "internal", "poe"]


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class CpuOption(_Strict):
    name: str = Field(min_length=1, max_length=120)
    cores: int | None = Field(default=None, ge=1)
    threads: int | None = Field(default=None, ge=1)
    base_ghz: float | None = Field(default=None, gt=0)
    boost_ghz: float | None = Field(default=None, gt=0)
    tdp_w: int | None = Field(default=None, gt=0)

    @model_validator(mode="after")
    def _check(self) -> "CpuOption":
        if self.cores and self.threads and self.threads < self.cores:
            raise ValueError("threads must be at least cores")
        if self.base_ghz and self.boost_ghz and self.boost_ghz < self.base_ghz:
            raise ValueError("boost_ghz must be at least base_ghz")
        return self


class RamSpec(_Strict):
    type: str | None = Field(default=None, max_length=40)
    slots: int | None = Field(default=None, ge=0, le=16)
    max_gb: int | None = Field(default=None, gt=0)
    speed_mts: int | None = Field(default=None, gt=0)


class StorageSpec(_Strict):
    m2_nvme: int | None = Field(default=None, ge=0)
    m2_sata: int | None = Field(default=None, ge=0)
    bays_25: int | None = Field(default=None, ge=0)
    bays_35: int | None = Field(default=None, ge=0)
    pcie: str | None = Field(default=None, max_length=120)


class NicSpec(_Strict):
    count: int = Field(ge=1)
    speed_mbps: int = Field(gt=0)
    chipset: str | None = Field(default=None, max_length=80)


class Dimensions(_Strict):
    w: float | None = Field(default=None, gt=0)
    d: float | None = Field(default=None, gt=0)
    h: float | None = Field(default=None, gt=0)


class ModelSpecs(_Strict):
    family: str | None = Field(default=None, max_length=80)
    form_factor: FormFactor | None = None
    release_year: int | None = Field(default=None, ge=1990, le=2100)
    cpu_options: list[CpuOption] = Field(default_factory=list)
    ram: RamSpec | None = None
    storage: StorageSpec | None = None
    nics: list[NicSpec] = Field(default_factory=list)
    video: str | None = Field(default=None, max_length=200)
    usb: str | None = Field(default=None, max_length=200)
    power_w: int | None = Field(default=None, gt=0)
    power_type: PowerType | None = None
    poe_budget_w: int | None = Field(default=None, gt=0)
    vpro_amt: bool | None = None
    dimensions_mm: Dimensions | None = None
    weight_kg: float | None = Field(default=None, gt=0)
    source: str | None = Field(default=None, max_length=500)
    verified: bool = False

    @model_validator(mode="after")
    def _check(self) -> "ModelSpecs":
        if self.source is not None and (
            not self.source.startswith("https://") or len(self.source) <= len("https://")
        ):
            raise ValueError("source must be an https URL")
        if self.verified and not self.source:
            raise ValueError("verified specs need a source URL")
        return self


class ModelDefinition(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    slug: str
    vendor: str = Field(min_length=1, max_length=80)
    name: str = Field(min_length=1, max_length=120)
    kind: Kind
    height_u: int = Field(default=0, ge=0, le=4)
    groups: list[PortGroup] = Field(default_factory=list)
    specs: ModelSpecs | None = None

    @model_validator(mode="after")
    def _check(self) -> "ModelDefinition":
        if not SLUG_RE.match(self.slug):
            raise ValueError("slug must match ^[a-z0-9][a-z0-9-]{1,79}$")
        ids = [g.id for g in self.groups]
        dupes = sorted({i for i in ids if ids.count(i) > 1})
        if dupes:
            raise ValueError(f"duplicate group id: {dupes}")
        total = sum(g.count for g in self.groups)
        if not 1 <= total <= MAX_PORTS:
            raise ValueError(f"a model needs 1 to {MAX_PORTS} ports in total, got {total}")
        used: dict[str, set[int]] = {}
        for g in self.groups:
            numbers = set(range(g.start, g.start + g.count))
            clash = used.setdefault(g.type, set()) & numbers
            if clash:
                raise ValueError(f"port numbers {sorted(clash)} are used twice in {g.type} groups")
            used[g.type] |= numbers
        return self


class ExpandedPort(BaseModel):
    number: int
    label: str
    group: str
    type: PortType
    speed_mbps: int | None
    poe: bool
    row: int
    col: int


class DeviceModelSummary(BaseModel):
    slug: str
    vendor: str
    name: str
    kind: Kind
    height_u: int
    port_count: int
    builtin: bool
    family: str | None = None
    form_factor: FormFactor | None = None
    ram_max_gb: int | None = None
    has_25_bay: bool = False
    max_nic_mbps: int | None = None


class DeviceModelRead(DeviceModelSummary):
    specs: ModelSpecs | None = None
    groups: list[PortGroup]
    ports: list[ExpandedPort]


class CloneBody(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    slug: str
    name: str = Field(min_length=1, max_length=120)

    @model_validator(mode="after")
    def _slug(self) -> "CloneBody":
        if not SLUG_RE.match(self.slug):
            raise ValueError("slug must match ^[a-z0-9][a-z0-9-]{1,79}$")
        return self
