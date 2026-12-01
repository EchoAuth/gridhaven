from datetime import UTC, datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

Side = Literal["front", "rear"]


class CableEnd(BaseModel):
    node_id: int
    port_key: str = Field(max_length=48)
    side: Side = "front"


class CableEndRead(CableEnd):
    node_label: str


class CableCreate(BaseModel):
    a: CableEnd
    b: CableEnd
    label: str = Field(default="", max_length=120)
    color: str = Field(default="", max_length=16)


class CableUpdate(BaseModel):
    label: str | None = Field(default=None, max_length=120)
    color: str | None = Field(default=None, max_length=16)


class CableRead(BaseModel):
    id: int
    canvas_id: int
    a: CableEndRead
    b: CableEndRead
    link_id: int | None
    bond_id: int | None = None
    label: str
    color: str
    created_at: datetime
    updated_at: datetime

    @field_validator("created_at", "updated_at")
    @classmethod
    def _utc(cls, value: datetime) -> datetime:
        return value.replace(tzinfo=UTC) if value.tzinfo is None else value


class TraceHop(BaseModel):
    node_id: int
    node_label: str
    port_key: str
    side: Side


class CableTrace(BaseModel):
    hops: list[TraceHop]
    cable_ids: list[int]
    complete: bool
