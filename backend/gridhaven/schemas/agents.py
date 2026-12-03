from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

from gridhaven.api.agent_tokens import AgentSummary

AgentHealth = Literal["ok", "warn", "degraded", "unknown"]


class AgentMetricOut(BaseModel):
    at: datetime
    cpu_pct: float | None = None
    load1: float | None = None
    mem_pct: float | None = None
    swap_pct: float | None = None
    uptime_s: int | None = None
    net_rx_bps: float | None = None
    net_tx_bps: float | None = None
    disks: list[dict[str, Any]] = Field(default_factory=list)
    public_ip: str = ""


class AgentPoint(BaseModel):
    at: datetime
    cpu_pct: float | None = None
    mem_pct: float | None = None
    cpu_max: float | None = None
    mem_max: float | None = None


class AgentOverview(AgentSummary):
    os: str = ""
    canvas_id: int | None = None
    latest: AgentMetricOut | None = None
    health: AgentHealth = "unknown"
    problems: list[str] = Field(default_factory=list)
    errors: list[str] = Field(default_factory=list)


class AgentDetail(AgentOverview):
    history: list[AgentPoint] = Field(default_factory=list)
