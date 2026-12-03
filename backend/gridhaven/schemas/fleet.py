from pydantic import BaseModel, Field

from gridhaven.schemas.agents import AgentOverview


class FleetSpark(BaseModel):
    cpu: list[float | None] = Field(default_factory=list)
    mem: list[float | None] = Field(default_factory=list)


class FleetRow(AgentOverview):
    tags: list[str] = Field(default_factory=list)
    zone_id: int | None = None
    zone_name: str | None = None
    load1: float | None = None
    cpu_pct: float | None = None
    mem_pct: float | None = None
    disk_pct: float | None = None
    uptime_s: int | None = None
    containers_up: int | None = None
    containers_total: int | None = None
    updates_pending: int = 0
    updates_security: int = 0
    cert_days_min: int | None = None
    spark: FleetSpark = Field(default_factory=FleetSpark)


class FleetCounters(BaseModel):
    total: int = 0
    online: int = 0
    offline: int = 0
    problems: int = 0
    need_updates: int = 0
    outdated: int = 0


class FleetOut(BaseModel):
    counters: FleetCounters
    rows: list[FleetRow]
