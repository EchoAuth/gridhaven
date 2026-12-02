from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class MediaFileOut(BaseModel):
    id: int
    node_id: int
    node_name: str
    kind: Literal["photo", "manual"]
    title: str
    original_name: str
    mime: str
    size_bytes: int
    sha256: str
    created_at: datetime
    url: str


class MediaUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    title: str | None = Field(default=None, min_length=1, max_length=200)


class MediaSummary(BaseModel):
    total_files: int
    total_bytes: int
    photos: int
    manuals: int
    devices_with_media: int
