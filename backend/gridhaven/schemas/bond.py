from datetime import UTC, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

BondMode = Literal["lacp", "static", "active-backup"]


class BondCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=40)
    mode: BondMode = "lacp"
    cable_ids: list[int]


class BondUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str | None = Field(default=None, min_length=1, max_length=40)
    mode: BondMode | None = None
    cable_ids: list[int] | None = None

    @model_validator(mode="after")
    def _no_null(self) -> "BondUpdate":
        for field in self.model_fields_set:
            if getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        return self


class BondRead(BaseModel):
    id: int
    canvas_id: int
    a_node_id: int
    b_node_id: int
    name: str
    mode: BondMode
    link_id: int | None
    cable_ids: list[int]
    created_at: datetime
    updated_at: datetime

    @field_validator("created_at", "updated_at")
    @classmethod
    def _utc(cls, value: datetime) -> datetime:
        return value.replace(tzinfo=UTC) if value.tzinfo is None else value
