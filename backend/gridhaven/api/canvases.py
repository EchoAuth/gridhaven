import re
from datetime import UTC, datetime
from types import SimpleNamespace
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Response
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from gridhaven.api.deps import SessionDep, UserDep, get_or_404, unprocessable
from gridhaven.config import get_settings
from gridhaven.models import (
    Canvas,
    Check,
    CheckState,
    Link,
    Node,
    NodeEvent,
    NodePort,
    PortSource,
    ScanJob,
)
from gridhaven.neighbours import resolve
from gridhaven.schemas import (
    CanvasCreate,
    CanvasDetail,
    CanvasRead,
    CanvasSummary,
    CanvasUpdate,
    Layout,
    LayoutFile,
    NodeEventRead,
    ResolveResult,
    UnresolvedNeighbour,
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


@router.get("/{canvas_id}/changes", response_model=list[NodeEventRead])
def list_changes(
    canvas_id: int,
    session: SessionDep,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
) -> list[NodeEvent]:
    get_or_404(session, Canvas, canvas_id)
    return list(
        session.scalars(
            select(NodeEvent)
            .where(NodeEvent.canvas_id == canvas_id)
            .order_by(NodeEvent.at.desc(), NodeEvent.id.desc())
            .limit(limit)
        )
    )


def _unresolved_rows(session: Session, canvas_id: int) -> list[tuple[NodePort, Node]]:
    rows = session.execute(
        select(NodePort, Node)
        .join(Node, Node.id == NodePort.node_id)
        .where(
            Node.canvas_id == canvas_id,
            NodePort.source != PortSource.manual,
            NodePort.connected_node_id.is_(None),
        )
        .order_by(NodePort.observed_at.desc(), NodePort.id.desc())
    ).all()
    return [
        (r, n)
        for r, n in rows
        if r.remote_chassis_id or r.remote_name or r.remote_ip or r.remote_macs
    ]


@router.get("/{canvas_id}/neighbours/unresolved", response_model=list[UnresolvedNeighbour])
def unresolved_neighbours(canvas_id: int, session: SessionDep) -> list[UnresolvedNeighbour]:
    get_or_404(session, Canvas, canvas_id)
    rows = [(r, n.label) for r, n in _unresolved_rows(session, canvas_id)]
    return [
        UnresolvedNeighbour(
            node_id=r.node_id,
            node_label=label,
            port_key=f"{r.group_id}:{r.number}",
            source=r.source,
            chassis_id=r.remote_chassis_id,
            port_id=r.remote_port_id,
            name=r.remote_name,
            ip=r.remote_ip,
            macs=r.remote_macs or [],
            observed_at=r.observed_at,
        )
        for r, label in rows
    ]


@router.post("/{canvas_id}/neighbours/resolve", response_model=ResolveResult)
def resolve_neighbours(canvas_id: int, session: SessionDep, _user: UserDep) -> ResolveResult:
    get_or_404(session, Canvas, canvas_id)
    rows = _unresolved_rows(session, canvas_id)
    resolved = 0
    for row, node in rows:
        item = SimpleNamespace(
            chassis_id=row.remote_chassis_id,
            port_id=row.remote_port_id,
            name=row.remote_name,
            ip=row.remote_ip,
            macs=list(row.remote_macs or []),
        )
        peer_id, peer_key = resolve(session, node, item)
        if peer_id is not None:
            row.connected_node_id = peer_id
            row.connected_port_key = peer_key
            resolved += 1
    session.commit()
    return ResolveResult(checked=len(rows), resolved=resolved)


@router.get("/{canvas_id}/summary", response_model=CanvasSummary)
def canvas_summary(canvas_id: int, session: SessionDep) -> CanvasSummary:
    get_or_404(session, Canvas, canvas_id)
    node_ids = list(session.scalars(select(Node.id).where(Node.canvas_id == canvas_id)))
    states: dict[int, set[CheckState]] = {}
    rows = session.execute(
        select(Check.node_id, Check.last_state)
        .join(Node, Node.id == Check.node_id)
        .where(Node.canvas_id == canvas_id, Check.enabled.is_(True))
    ).all()
    for node_id, state in rows:
        states.setdefault(node_id, set()).add(state)
    counts = {"up": 0, "down": 0, "unknown": 0}
    for node_id in node_ids:
        items = states.get(node_id, set())
        if CheckState.down in items:
            counts["down"] += 1
        elif not items or CheckState.unknown in items:
            counts["unknown"] += 1
        else:
            counts["up"] += 1
    scan = session.scalars(
        select(ScanJob)
        .where(ScanJob.finished_at.is_not(None))
        .order_by(ScanJob.finished_at.desc(), ScanJob.id.desc())
        .limit(1)
    ).first()
    links = session.scalar(
        select(func.count()).select_from(Link).where(Link.canvas_id == canvas_id)
    )
    return CanvasSummary(
        nodes=len(node_ids),
        degraded=0,
        links=links or 0,
        last_scan_at=scan.finished_at if scan else None,
        last_scan_cidr=scan.cidr if scan else None,
        **counts,
    )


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
