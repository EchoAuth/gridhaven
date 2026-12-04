import re
from datetime import datetime
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, Field, model_validator

StorageKind = Literal["nvme", "sata_ssd", "hdd", "emmc", "other"]
StorageHealth = Literal["ok", "warn", "failed", "unknown"]
SpecSourceName = Literal["manual", "agent", "proxmox", "snmp"]

_MAC_RE = re.compile(r"^[0-9a-fA-F]{2}([:-])(?:[0-9a-fA-F]{2}\1){4}[0-9a-fA-F]{2}$")


def normalise_mac(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.strip()
    if not _MAC_RE.match(value):
        raise ValueError("MAC must look like aa:bb:cc:dd:ee:ff")
    return value.replace("-", ":").lower()


Mac = Annotated[str, AfterValidator(normalise_mac)]


class StorageIn(BaseModel):
    device: str = Field(min_length=1, max_length=80)
    kind: StorageKind = "other"
    size_gb: float = Field(gt=0, le=1_000_000)
    health: StorageHealth = "unknown"


class NicIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    mac: Mac | None = None
    speed_mbps: int | None = Field(default=None, ge=1, le=1_000_000)


class StorageOut(StorageIn):
    id: int
    source: SpecSourceName


class NicOut(NicIn):
    id: int
    source: SpecSourceName


class SpecScalars(BaseModel):
    cpu_model: str | None = Field(default=None, max_length=120)
    cpu_cores: int | None = Field(default=None, ge=1, le=1024)
    cpu_threads: int | None = Field(default=None, ge=1, le=1024)
    ram_installed_gb: float | None = Field(default=None, ge=0, le=16384)
    ram_slots_total: int | None = Field(default=None, ge=0, le=1024)
    ram_slots_free: int | None = Field(default=None, ge=0, le=1024)


def check_consistent(cores: int | None, threads: int | None, total: int | None, free: int | None):  # type: ignore[no-untyped-def]
    if cores is not None and threads is not None and threads < cores:
        raise ValueError("cpu_threads must be at least cpu_cores")
    if total is not None and free is not None and free > total:
        raise ValueError("ram_slots_free cannot exceed ram_slots_total")


class NodeSpecUpdate(SpecScalars):
    storage: list[StorageIn] | None = Field(default=None, max_length=64)
    nics: list[NicIn] | None = Field(default=None, max_length=64)

    @model_validator(mode="after")
    def _consistent(self) -> "NodeSpecUpdate":
        check_consistent(
            self.cpu_cores, self.cpu_threads, self.ram_slots_total, self.ram_slots_free
        )
        return self


class NodeSpecOut(SpecScalars):
    node_id: int
    model_slug: str | None = None
    sources: dict[str, SpecSourceName] = Field(default_factory=dict)
    storage: list[StorageOut] = Field(default_factory=list)
    nics: list[NicOut] = Field(default_factory=list)
    updated_at: datetime | None = None


class HardwareTotals(BaseModel):
    devices: int = 0
    with_specs: int = 0
    cores: int = 0
    threads: int = 0
    ram_gb: float = 0
    storage_gb: float = 0


class HardwareRow(BaseModel):
    node_id: int
    name: str
    canvas_id: int
    zone_id: int | None = None
    model_slug: str | None = None
    cpu_model: str | None = None
    cpu_cores: int | None = None
    cpu_threads: int | None = None
    ram_installed_gb: float | None = None
    ram_slots_free: int | None = None
    storage_gb: float = 0
    storage_count: int = 0
    nic_count: int = 0


class HardwareOut(BaseModel):
    totals: HardwareTotals
    rows: list[HardwareRow]
