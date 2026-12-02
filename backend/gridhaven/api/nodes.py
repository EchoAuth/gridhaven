from typing import Annotated

from fastapi import APIRouter, Query, Response
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from gridhaven import events_log, media_files
from gridhaven.api.deps import SessionDep, get_or_404, unprocessable
from gridhaven.catalog.loader import is_builtin
from gridhaven.config import get_settings
from gridhaven.models import Canvas, DeviceModel, MediaFile, Node, NodeType, Zone
from gridhaven.schemas import NodeCreate, NodeRead, NodeUpdate

router = APIRouter(tags=["nodes"])


def _check_refs(
    session: Session,
    canvas_id: int,
    zone_id: int | None,
    parent_id: int | None,
    self_id: int | None,
) -> None:
    if zone_id is not None:
        zone = session.get(Zone, zone_id)
        if zone is None or zone.canvas_id != canvas_id:
            raise unprocessable(f"zone_id {zone_id} does not exist on this canvas")
    if parent_id is not None:
        if parent_id == self_id:
            raise unprocessable("parent_id cannot be the node itself")
        parent = session.get(Node, parent_id)
        if parent is None or parent.canvas_id != canvas_id:
            raise unprocessable(f"parent_id {parent_id} does not exist on this canvas")


def _check_model_slug(session: Session, slug: str | None) -> None:
    if slug is None or is_builtin(slug):
        return
    if session.scalar(select(DeviceModel.id).where(DeviceModel.slug == slug)) is None:
        raise unprocessable(f"model_slug {slug!r} is not a known device model")


def _escape_like(text: str) -> str:
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


@router.get("/canvases/{canvas_id}/nodes", response_model=list[NodeRead])
def list_nodes(
    canvas_id: int,
    session: SessionDep,
    type_: Annotated[NodeType | None, Query(alias="type")] = None,
    zone_id: int | None = None,
    q: str | None = None,
) -> list[Node]:
    get_or_404(session, Canvas, canvas_id)
    stmt = select(Node).where(Node.canvas_id == canvas_id)
    if type_ is not None:
        stmt = stmt.where(Node.type == type_)
    if zone_id is not None:
        stmt = stmt.where(Node.zone_id == zone_id)
    if q:
        like = f"%{_escape_like(q.lower())}%"
        stmt = stmt.where(
            or_(*(col.ilike(like, escape="\\") for col in (Node.label, Node.hostname, Node.ip)))
        )
    return list(session.scalars(stmt.order_by(Node.id)))


@router.post("/canvases/{canvas_id}/nodes", response_model=NodeRead, status_code=201)
def create_node(canvas_id: int, body: NodeCreate, session: SessionDep) -> Node:
    get_or_404(session, Canvas, canvas_id)
    _check_refs(session, canvas_id, body.zone_id, body.parent_id, None)
    _check_model_slug(session, body.model_slug)
    data = body.model_dump()
    data["meta_json"] = data.pop("meta")
    node = Node(canvas_id=canvas_id, **data)
    session.add(node)
    session.flush()
    events_log.record(session, node, "created")
    session.commit()
    events_log.notify(canvas_id)
    return node


@router.get("/nodes/{node_id}", response_model=NodeRead)
def get_node(node_id: int, session: SessionDep) -> Node:
    return get_or_404(session, Node, node_id)


@router.patch("/nodes/{node_id}", response_model=NodeRead)
def update_node(node_id: int, body: NodeUpdate, session: SessionDep) -> Node:
    node = get_or_404(session, Node, node_id)
    data = body.model_dump(exclude_unset=True)
    _check_refs(
        session,
        node.canvas_id,
        data.get("zone_id"),
        data.get("parent_id"),
        node.id,
    )
    _check_model_slug(session, data.get("model_slug"))
    if "meta" in data:
        data["meta_json"] = data.pop("meta")
    old_ip = node.ip
    for key, value in data.items():
        setattr(node, key, value)
    changed_ip = node.ip != old_ip
    if changed_ip:
        events_log.record(session, node, "ip_changed", events_log.ip_change_detail(old_ip, node.ip))
    session.commit()
    if changed_ip:
        events_log.notify(node.canvas_id)
    return node


@router.delete("/nodes/{node_id}", status_code=204)
def delete_node(node_id: int, session: SessionDep) -> Response:
    node = get_or_404(session, Node, node_id)
    canvas_id = node.canvas_id
    stored = list(
        session.scalars(select(MediaFile.stored_name).where(MediaFile.node_id == node.id))
    )
    events_log.record(session, node, "deleted")
    session.delete(node)
    session.commit()
    for name in stored:
        media_files.remove(get_settings().data_dir, name)
    events_log.notify(canvas_id)
    return Response(status_code=204)
