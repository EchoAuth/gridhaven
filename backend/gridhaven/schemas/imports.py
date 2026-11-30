from typing import Literal

from pydantic import BaseModel, Field


class ImportRequest(BaseModel):
    canvas_id: int
    format: Literal["csv", "json"]
    content: str
    mode: Literal["skip", "update"] = "skip"
    create_zones: bool = False
    dry_run: bool = True


class ImportSummary(BaseModel):
    create: int = 0
    update: int = 0
    skip: int = 0
    error: int = 0
    links: int = 0
    zones: int = 0


class ImportRowOut(BaseModel):
    row: int
    label: str
    action: Literal["create", "update", "skip", "error"]
    node_id: int | None = None
    errors: list[str] = Field(default_factory=list)
    changes: dict[str, list[str]] = Field(default_factory=dict)


class ImportLinkOut(BaseModel):
    source: str
    target: str
    action: Literal["create", "skip", "error"]
    errors: list[str] = Field(default_factory=list)


class ImportReportOut(BaseModel):
    dry_run: bool
    committed: bool
    summary: ImportSummary
    rows: list[ImportRowOut]
    links: list[ImportLinkOut]
    warnings: list[str]
