from datetime import UTC, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

RackFace = Literal["front", "rear"]


def _no_null(model: BaseModel, fields: tuple[str, ...]) -> None:
    for field in fields:
        if field in model.model_fields_set and getattr(model, field) is None:
            raise ValueError(f"{field} cannot be null")


class RackCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    canvas_id: int
    name: str = Field(min_length=1, max_length=80)
    location: str = Field(default="", max_length=120)
    height_u: int = Field(default=42, ge=1, le=60)
    power_budget_w: float | None = Field(default=None, ge=0)
    notes: str = ""


class RackUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str | None = Field(default=None, min_length=1, max_length=80)
    location: str | None = Field(default=None, max_length=120)
    height_u: int | None = Field(default=None, ge=1, le=60)
    power_budget_w: float | None = Field(default=None, ge=0)
    notes: str | None = None

    @model_validator(mode="after")
    def _check(self) -> "RackUpdate":
        _no_null(self, ("name", "location", "height_u", "notes"))
        return self


class RackUnitCreate(BaseModel):
    node_id: int
    position_u: int = Field(ge=1)
    height_u: int | None = Field(default=None, ge=1, le=10)
    face: RackFace = "front"
    power_draw_w: float | None = Field(default=None, ge=0)


class RackUnitUpdate(BaseModel):
    position_u: int | None = Field(default=None, ge=1)
    height_u: int | None = Field(default=None, ge=1, le=10)
    face: RackFace | None = None
    power_draw_w: float | None = Field(default=None, ge=0)

    @model_validator(mode="after")
    def _check(self) -> "RackUnitUpdate":
        _no_null(self, ("position_u", "height_u", "face"))
        return self


def _utc(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value


class RackUnitOut(BaseModel):
    id: int
    rack_id: int
    node_id: int
    node_label: str
    node_type: str
    model_slug: str | None
    position_u: int
    height_u: int
    top_u: int
    face: RackFace
    power_draw_w: float | None


class RackOut(BaseModel):
    id: int
    canvas_id: int
    name: str
    location: str
    height_u: int
    power_budget_w: float | None
    notes: str
    units: list[RackUnitOut]
    used_u: int
    free_u: int
    power_draw_w: float
    power_over_budget: bool
    created_at: datetime
    updated_at: datetime

    @field_validator("created_at", "updated_at")
    @classmethod
    def _tz(cls, value: datetime) -> datetime:
        return _utc(value)
