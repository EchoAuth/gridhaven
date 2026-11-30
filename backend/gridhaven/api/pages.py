from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Response
from fastapi.responses import JSONResponse
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from gridhaven.api.deps import SessionDep, get_or_404, unprocessable
from gridhaven.docs.links import extract_links, slugify
from gridhaven.docs.search import search
from gridhaven.models import Node, Page, PageRevision
from gridhaven.schemas.docs import (
    PageCreate,
    PageLink,
    PageRead,
    PageSummary,
    PageUpdate,
    RestoreBody,
    RevisionRead,
    RevisionSummary,
    SearchResult,
)

router = APIRouter(tags=["pages"])


def _escape_like(text: str) -> str:
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _latest_rev(session: Session, page_id: int) -> int:
    return (
        session.scalar(select(func.max(PageRevision.rev)).where(PageRevision.page_id == page_id))
        or 0
    )


def _summary(session: Session, page: Page, rev: int | None = None) -> PageSummary:
    return PageSummary(
        id=page.id,
        slug=page.slug,
        title=page.title,
        node_id=page.node_id,
        updated_at=page.updated_at,
        rev=_latest_rev(session, page.id) if rev is None else rev,
    )


def _read(session: Session, page: Page) -> PageRead:
    slugs = extract_links(page.body_md)
    found = {p.slug: p.title for p in session.scalars(select(Page).where(Page.slug.in_(slugs)))}
    links = [PageLink(slug=s, title=found.get(s), exists=s in found) for s in slugs]
    backlinks = [
        _summary(session, other)
        for other in session.scalars(
            select(Page).where(Page.id != page.id, Page.body_md.contains("[[")).order_by(Page.title)
        )
        if page.slug in extract_links(other.body_md)
    ]
    return PageRead(
        id=page.id,
        slug=page.slug,
        title=page.title,
        body_md=page.body_md,
        node_id=page.node_id,
        rev=_latest_rev(session, page.id),
        created_at=page.created_at,
        updated_at=page.updated_at,
        links=links,
        backlinks=backlinks,
    )


def _resolve_slug(explicit: str | None, title: str) -> str:
    slug = slugify(explicit if explicit else title)
    if not slug:
        raise unprocessable("slug is empty after normalisation")
    return slug


def _slug_taken(session: Session, slug: str, self_id: int | None) -> bool:
    other = session.scalar(select(Page.id).where(Page.slug == slug))
    return other is not None and other != self_id


def _conflict(current_rev: int) -> JSONResponse:
    return JSONResponse(status_code=409, content={"detail": "conflict", "current_rev": current_rev})


@router.get("/pages", response_model=list[PageSummary])
def list_pages(
    session: SessionDep, node_id: int | None = None, q: str | None = None
) -> list[PageSummary]:
    stmt = select(Page)
    if node_id is not None:
        stmt = stmt.where(Page.node_id == node_id)
    if q:
        stmt = stmt.where(Page.title.ilike(f"%{_escape_like(q)}%", escape="\\"))
    pages = session.scalars(stmt.order_by(func.lower(Page.title), Page.id))
    return [_summary(session, p) for p in pages]


@router.post("/pages", response_model=PageRead, status_code=201)
def create_page(body: PageCreate, session: SessionDep) -> PageRead:
    slug = _resolve_slug(body.slug, body.title)
    if body.node_id is not None:
        if session.get(Node, body.node_id) is None:
            raise unprocessable(f"node_id {body.node_id} does not exist")
        if session.scalar(select(Page.id).where(Page.node_id == body.node_id)) is not None:
            raise HTTPException(status_code=409, detail="node already has a page")
    if _slug_taken(session, slug, None):
        raise HTTPException(status_code=409, detail=f"slug {slug!r} is taken")
    page = Page(slug=slug, title=body.title, body_md=body.body_md, node_id=body.node_id)
    page.revisions.append(PageRevision(rev=1, title=body.title, body_md=body.body_md))
    session.add(page)
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        raise HTTPException(status_code=409, detail="slug or node already in use") from None
    return _read(session, page)


@router.get("/pages/by-slug/{slug}", response_model=PageRead)
def get_page_by_slug(slug: str, session: SessionDep) -> PageRead:
    page = session.scalar(select(Page).where(Page.slug == slug))
    if page is None:
        raise HTTPException(status_code=404, detail=f"Page {slug!r} not found")
    return _read(session, page)


@router.get("/pages/{page_id}", response_model=PageRead)
def get_page(page_id: int, session: SessionDep) -> PageRead:
    return _read(session, get_or_404(session, Page, page_id))


@router.get("/nodes/{node_id}/page", response_model=PageRead)
def get_node_page(node_id: int, session: SessionDep) -> PageRead:
    page = session.scalar(select(Page).where(Page.node_id == node_id))
    if page is None:
        raise HTTPException(status_code=404, detail=f"Node {node_id} has no page")
    return _read(session, page)


def _write_revision(
    session: Session,
    page: Page,
    title: str,
    body_md: str,
    slug: str | None,
    base_rev: int,
) -> PageRead | JSONResponse:
    current = _latest_rev(session, page.id)
    if base_rev != current:
        return _conflict(current)
    new_slug = _resolve_slug(slug, title) if slug else page.slug
    if _slug_taken(session, new_slug, page.id):
        raise HTTPException(status_code=409, detail=f"slug {new_slug!r} is taken")
    if (title, body_md, new_slug) == (page.title, page.body_md, page.slug):
        return _read(session, page)
    page.slug = new_slug
    page.title = title
    page.body_md = body_md
    page.revisions.append(PageRevision(rev=current + 1, title=title, body_md=body_md))
    session.commit()
    return _read(session, page)


@router.put(
    "/pages/{page_id}", response_model=PageRead, responses={409: {"description": "Conflict"}}
)
def update_page(page_id: int, body: PageUpdate, session: SessionDep):  # type: ignore[no-untyped-def]
    page = get_or_404(session, Page, page_id)
    return _write_revision(session, page, body.title, body.body_md, body.slug, body.base_rev)


@router.delete("/pages/{page_id}", status_code=204)
def delete_page(page_id: int, session: SessionDep) -> Response:
    session.delete(get_or_404(session, Page, page_id))
    session.commit()
    return Response(status_code=204)


@router.get("/pages/{page_id}/revisions", response_model=list[RevisionSummary])
def list_revisions(page_id: int, session: SessionDep) -> list[RevisionSummary]:
    get_or_404(session, Page, page_id)
    revs = session.scalars(
        select(PageRevision)
        .where(PageRevision.page_id == page_id)
        .order_by(PageRevision.rev.desc())
    )
    return [
        RevisionSummary(
            rev=r.rev, title=r.title, created_at=r.created_at, size=len(r.body_md.encode())
        )
        for r in revs
    ]


def _get_revision(session: Session, page_id: int, rev: int) -> PageRevision:
    get_or_404(session, Page, page_id)
    row = session.scalar(
        select(PageRevision).where(PageRevision.page_id == page_id, PageRevision.rev == rev)
    )
    if row is None:
        raise HTTPException(status_code=404, detail=f"Revision {rev} not found")
    return row


@router.get("/pages/{page_id}/revisions/{rev}", response_model=RevisionRead)
def get_revision(page_id: int, rev: int, session: SessionDep) -> PageRevision:
    return _get_revision(session, page_id, rev)


@router.post(
    "/pages/{page_id}/revisions/{rev}/restore",
    response_model=PageRead,
    responses={409: {"description": "Conflict"}},
)
def restore_revision(page_id: int, rev: int, body: RestoreBody, session: SessionDep):  # type: ignore[no-untyped-def]
    row = _get_revision(session, page_id, rev)
    page = get_or_404(session, Page, page_id)
    return _write_revision(session, page, row.title, row.body_md, None, body.base_rev)


@router.get("/search", response_model=list[SearchResult])
def search_pages(
    session: SessionDep,
    q: str = "",
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
) -> list[SearchResult]:
    return [
        SearchResult(page_id=h.page_id, slug=h.slug, title=h.title, snippet=h.snippet)
        for h in search(session, q, limit)
    ]
