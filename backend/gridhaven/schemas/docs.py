from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class _Base(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)


class PageSummary(BaseModel):
    id: int
    slug: str
    title: str
    node_id: int | None
    updated_at: datetime
    rev: int


class PageLink(BaseModel):
    slug: str
    title: str | None
    exists: bool


class PageRead(BaseModel):
    id: int
    slug: str
    title: str
    body_md: str
    node_id: int | None
    rev: int
    created_at: datetime
    updated_at: datetime
    links: list[PageLink]
    backlinks: list[PageSummary]


class PageCreate(_Base):
    title: str = Field(min_length=1, max_length=200)
    body_md: str = ""
    slug: str | None = Field(default=None, max_length=200)
    node_id: int | None = None


class PageUpdate(_Base):
    title: str = Field(min_length=1, max_length=200)
    body_md: str
    slug: str | None = Field(default=None, max_length=200)
    base_rev: int


class RestoreBody(BaseModel):
    base_rev: int


class RevisionSummary(BaseModel):
    rev: int
    title: str
    created_at: datetime
    size: int


class RevisionRead(BaseModel):
    rev: int
    title: str
    body_md: str
    created_at: datetime


class SearchResult(BaseModel):
    page_id: int
    slug: str
    title: str
    snippet: str
