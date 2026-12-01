from datetime import UTC, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


def _no_null(model: BaseModel, fields: tuple[str, ...]) -> None:
    for field in fields:
        if field in model.model_fields_set and getattr(model, field) is None:
            raise ValueError(f"{field} cannot be null")


class FloorPlanCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    canvas_id: int
    name: str = Field(min_length=1, max_length=80)
    notes: str = ""


class FloorPlanUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str | None = Field(default=None, min_length=1, max_length=80)
    notes: str | None = None

    @model_validator(mode="after")
    def _check(self) -> "FloorPlanUpdate":
        _no_null(self, ("name", "notes"))
        return self


class FloorPinCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    node_id: int | None = None
    rack_id: int | None = None
    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)
    label: str = Field(default="", max_length=80)

    @model_validator(mode="after")
    def _one_target(self) -> "FloorPinCreate":
        if (self.node_id is None) == (self.rack_id is None):
            raise ValueError("exactly one of node_id or rack_id is required")
        return self


class FloorPinUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    x: float | None = Field(default=None, ge=0, le=1)
    y: float | None = Field(default=None, ge=0, le=1)
    label: str | None = Field(default=None, max_length=80)

    @model_validator(mode="after")
    def _check(self) -> "FloorPinUpdate":
        _no_null(self, ("x", "y", "label"))
        return self


def _utc(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value


class FloorPinOut(BaseModel):
    id: int
    floor_plan_id: int
    node_id: int | None
    rack_id: int | None
    x: float
    y: float
    label: str
    target_label: str
    target_type: Literal["node", "rack"]
    node_type: str | None
    status: Literal["up", "down", "unknown"] | None


class FloorPlanOut(BaseModel):
    id: int
    canvas_id: int
    name: str
    notes: str
    has_image: bool
    image_url: str | None
    image_mime: str | None
    image_width: int | None
    image_height: int | None
    pins: list[FloorPinOut]
    created_at: datetime
    updated_at: datetime

    @field_validator("created_at", "updated_at")
    @classmethod
    def _tz(cls, value: datetime) -> datetime:
        return _utc(value)
