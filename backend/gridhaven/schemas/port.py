from datetime import UTC, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from gridhaven.catalog.schema import PortType
from gridhaven.models.port import PortSource, PortState


class Observation(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    source: PortSource
    state: PortState
    speed_mbps: int | None
    poe_watts: float | None
    vlan_id: int | None
    connected_node_id: int | None
    connected_port_key: str | None
    mac: str
    observed_at: datetime

    @field_validator("observed_at")
    @classmethod
    def _utc(cls, value: datetime) -> datetime:
        return value.replace(tzinfo=UTC) if value.tzinfo is None else value


class PortConnection(BaseModel):
    node_id: int
    label: str
    port_key: str | None


class PortRow(BaseModel):
    key: str
    group: str
    number: int
    label: str
    type: PortType
    poe_capable: bool
    state: PortState
    speed_mbps: int | None
    poe_watts: float | None
    vlan_id: int | None
    tagged_vlans: list[int]
    description: str
    connected: PortConnection | None
    panel_state: Literal["known", "unidentified", "nolink"]
    sources: list[Observation]


class NodePorts(BaseModel):
    node_id: int
    model_slug: str | None
    ports: list[PortRow]


class PortUpdate(BaseModel):
    state: PortState | None = None
    speed_mbps: int | None = Field(default=None, gt=0)
    poe_watts: float | None = Field(default=None, ge=0, le=100)
    vlan_id: int | None = Field(default=None, ge=1, le=4094)
    tagged_vlans: list[int] | None = None
    description: str | None = Field(default=None, max_length=120)
    connected_node_id: int | None = None
    connected_port_key: str | None = Field(default=None, max_length=48)

    @field_validator("tagged_vlans")
    @classmethod
    def _vlans(cls, value: list[int] | None) -> list[int] | None:
        if value is None:
            return value
        if any(not 1 <= v <= 4094 for v in value):
            raise ValueError("each tagged VLAN must be between 1 and 4094")
        if len(set(value)) != len(value):
            raise ValueError("tagged VLANs must be unique")
        return value
