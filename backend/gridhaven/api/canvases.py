import re
from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, Response
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from gridhaven.api.deps import SessionDep, get_or_404, unprocessable
from gridhaven.config import get_settings
from gridhaven.models import Canvas, Link, Node
from gridhaven.schemas import (
    CanvasCreate,
    CanvasDetail,
    CanvasRead,
    CanvasUpdate,
    Layout,
    LayoutFile,
)

router = APIRouter(prefix="/canvases", tags=["canvases"])

_DUPLICATE = "A canvas with this name already exists"


def _read(session: Session, canvas: Canvas) -> CanvasRead:
    out = CanvasRead.model_validate(canvas)
    out.node_count = session.scalar(
        select(func.count()).select_from(Node).where(Node.canvas_id == canvas.id)
    )
    out.link_count = session.scalar(
        select(func.count()).select_from(Link).where(Link.canvas_id == canvas.id)
    )
    return out


def _commit_unique(session: Session) -> None:
    try:
        session.commit()
    except IntegrityError as exc:
        session.rollback()
        raise HTTPException(status_code=409, detail=_DUPLICATE) from exc


@router.get("", response_model=list[CanvasRead])
def list_canvases(session: SessionDep) -> list[CanvasRead]:
    node_counts = (
        select(Node.canvas_id, func.count().label("n")).group_by(Node.canvas_id).subquery()
    )
    link_counts = (
        select(Link.canvas_id, func.count().label("n")).group_by(Link.canvas_id).subquery()
    )
    rows = session.execute(
        select(Canvas, node_counts.c.n, link_counts.c.n)
        .outerjoin(node_counts, node_counts.c.canvas_id == Canvas.id)
        .outerjoin(link_counts, link_counts.c.canvas_id == Canvas.id)
        .order_by(Canvas.is_default.desc(), Canvas.name)
    ).all()
    result = []
    for canvas, nodes, links in rows:
        out = CanvasRead.model_validate(canvas)
        out.node_count = nodes or 0
        out.link_count = links or 0
        result.append(out)
    return result


@router.post("", response_model=CanvasRead, status_code=201)
def create_canvas(body: CanvasCreate, session: SessionDep) -> CanvasRead:
    canvas = Canvas(**body.model_dump())
    if body.is_default:
        session.execute(update(Canvas).values(is_default=False))
    session.add(canvas)
    _commit_unique(session)
    session.refresh(canvas)
    return _read(session, canvas)


@router.get("/{canvas_id}", response_model=CanvasDetail)
def get_canvas(canvas_id: int, session: SessionDep) -> CanvasDetail:
    canvas = get_or_404(session, Canvas, canvas_id)
    out = CanvasDetail.model_validate(canvas)
    out.zones.sort(key=lambda i: i.id)
    out.nodes.sort(key=lambda i: i.id)
    out.links.sort(key=lambda i: i.id)
    out.node_count = len(out.nodes)
    out.link_count = len(out.links)
    return out


def _sorted(items):  # type: ignore[no-untyped-def]
    return sorted(items, key=lambda i: i.id)


@router.patch("/{canvas_id}", response_model=CanvasRead)
def update_canvas(canvas_id: int, body: CanvasUpdate, session: SessionDep) -> CanvasRead:
    canvas = get_or_404(session, Canvas, canvas_id)
    data = body.model_dump(exclude_unset=True)
    if data.get("is_default"):
        session.execute(update(Canvas).where(Canvas.id != canvas.id).values(is_default=False))
    for key, value in data.items():
        setattr(canvas, key, value)
    _commit_unique(session)
    session.refresh(canvas)
    return _read(session, canvas)


@router.delete("/{canvas_id}", status_code=204)
def delete_canvas(canvas_id: int, session: SessionDep) -> Response:
    canvas = get_or_404(session, Canvas, canvas_id)
    session.delete(canvas)
    session.commit()
    return Response(status_code=204)


def _layout(canvas: Canvas) -> Layout:
    return Layout.model_validate(
        {
            "viewport": canvas.viewport_json,
            "nodes": [
                {"id": n.id, "x": n.x, "y": n.y, "zone_id": n.zone_id}
                for n in _sorted(canvas.nodes)
            ],
            "zones": [
                {
                    "id": z.id,
                    "x": z.x,
                    "y": z.y,
                    "width": z.width,
                    "height": z.height,
                    "collapsed": z.collapsed,
                }
                for z in _sorted(canvas.zones)
            ],
        }
    )


@router.get("/{canvas_id}/layout", response_model=Layout)
def get_layout(canvas_id: int, session: SessionDep) -> Layout:
    return _layout(get_or_404(session, Canvas, canvas_id))


def _apply_layout(session: Session, canvas: Canvas, body: Layout) -> Layout:
    nodes = {n.id: n for n in canvas.nodes}
    zones = {z.id: z for z in canvas.zones}
    bad_nodes = sorted({n.id for n in body.nodes} - nodes.keys())
    bad_zones = sorted(
        ({z.id for z in body.zones} | {n.zone_id for n in body.nodes if n.zone_id is not None})
        - zones.keys()
    )
    if bad_nodes or bad_zones:
        parts = []
        if bad_nodes:
            parts.append(f"unknown node ids for this canvas: {bad_nodes}")
        if bad_zones:
            parts.append(f"unknown zone ids for this canvas: {bad_zones}")
        raise unprocessable("; ".join(parts))
    canvas.viewport_json = body.viewport.model_dump()
    canvas.layout_saved = True
    for item in body.nodes:
        node = nodes[item.id]
        node.x, node.y = item.x, item.y
        if "zone_id" in item.model_fields_set:
            node.zone_id = item.zone_id
    for z in body.zones:
        zone = zones[z.id]
        zone.x, zone.y, zone.width, zone.height = z.x, z.y, z.width, z.height
        if "collapsed" in z.model_fields_set and z.collapsed is not None:
            zone.collapsed = z.collapsed
    session.commit()
    session.refresh(canvas)
    return _layout(canvas)


@router.put("/{canvas_id}/layout", response_model=Layout)
def put_layout(canvas_id: int, body: Layout, session: SessionDep) -> Layout:
    canvas = get_or_404(session, Canvas, canvas_id)
    return _apply_layout(session, canvas, body)


def _slug(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")


@router.get("/{canvas_id}/layout/export", response_model=LayoutFile)
def export_layout(canvas_id: int, session: SessionDep) -> Response:
    canvas = get_or_404(session, Canvas, canvas_id)
    payload = LayoutFile(
        format="gridhaven.layout",
        version=1,
        canvas_id=canvas.id,
        canvas_name=canvas.name,
        exported_at=datetime.now(UTC),
        layout=_layout(canvas),
    )
    name = f"{_slug(get_settings().app_name)}-{_slug(canvas.name)}-layout.json"
    return Response(
        content=payload.model_dump_json(),
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="{name}"'},
    )


@router.post("/{canvas_id}/layout/import", response_model=Layout)
def import_layout(canvas_id: int, body: LayoutFile, session: SessionDep) -> Layout:
    canvas = get_or_404(session, Canvas, canvas_id)
    if body.canvas_id != canvas_id:
        raise unprocessable(f"layout was exported from canvas {body.canvas_id}, not {canvas_id}")
    return _apply_layout(session, canvas, body.layout)
