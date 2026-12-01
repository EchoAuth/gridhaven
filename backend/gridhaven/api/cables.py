from fastapi import APIRouter, HTTPException, Response
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from gridhaven.api.deps import SessionDep, UserDep, get_or_404, unprocessable
from gridhaven.api.ports import _model_for
from gridhaven.catalog.loader import expand_ports
from gridhaven.models import Bond, Cable, Canvas, Link, LinkKind, Node
from gridhaven.ports import port_key
from gridhaven.schemas import (
    CableCreate,
    CableEnd,
    CableEndRead,
    CableRead,
    CableTrace,
    CableUpdate,
    TraceHop,
)

router = APIRouter(tags=["cables"])

MAX_HOPS = 16
End = tuple[int, str, str]


def _is_panel(session: Session, node: Node) -> bool:
    model = _model_for(session, node.model_slug)
    return model is not None and model.kind == "patch_panel"


def _auto_label(a: Node, a_key: str, b: Node, b_key: str) -> str:
    return f"{a.label} {a_key} - {b.label} {b_key}"[:120]


def restore_link(session: Session, cable: Cable) -> None:
    """Give a cable back its own auto-labelled Map link."""
    a = session.get(Node, cable.a_node_id)
    b = session.get(Node, cable.b_node_id)
    if a is None or b is None:
        return
    link = Link(
        canvas_id=cable.canvas_id,
        source_id=a.id,
        target_id=b.id,
        kind=LinkKind.ethernet,
        label=_auto_label(a, cable.a_port_key, b, cable.b_port_key),
    )
    session.add(link)
    session.flush()
    cable.link_id = link.id


def relabel_bond(session: Session, bond: Bond) -> None:
    link = session.get(Link, bond.link_id) if bond.link_id is not None else None
    if link is None:
        return
    count = session.scalar(select(func.count()).select_from(Cable).where(Cable.bond_id == bond.id))
    link.label = f"{bond.name} ({count}x)"[:120]


def dissolve_bond(session: Session, bond: Bond) -> None:
    """Delete a bond and its link; every member gets its own link back."""
    for cable in session.scalars(select(Cable).where(Cable.bond_id == bond.id).order_by(Cable.id)):
        cable.bond_id = None
        restore_link(session, cable)
    link = session.get(Link, bond.link_id) if bond.link_id is not None else None
    session.delete(bond)
    session.flush()
    if link is not None:
        session.delete(link)
    session.flush()


def _read(session: Session, cable: Cable) -> CableRead:
    a = session.get(Node, cable.a_node_id)
    b = session.get(Node, cable.b_node_id)
    return CableRead(
        id=cable.id,
        canvas_id=cable.canvas_id,
        a=CableEndRead(
            node_id=cable.a_node_id,
            port_key=cable.a_port_key,
            side=cable.a_side,  # type: ignore[arg-type]
            node_label=a.label if a else "",
        ),
        b=CableEndRead(
            node_id=cable.b_node_id,
            port_key=cable.b_port_key,
            side=cable.b_side,  # type: ignore[arg-type]
            node_label=b.label if b else "",
        ),
        link_id=cable.link_id,
        bond_id=cable.bond_id,
        label=cable.label,
        color=cable.color,
        created_at=cable.created_at,
        updated_at=cable.updated_at,
    )


def _validate_end(session: Session, canvas_id: int, end: CableEnd, name: str) -> Node:
    node = session.get(Node, end.node_id)
    if node is None or node.canvas_id != canvas_id:
        raise unprocessable(f"{name}.node_id {end.node_id} does not exist on this canvas")
    if node.model_slug is None:
        raise unprocessable("node has no device model")
    model = _model_for(session, node.model_slug)
    if model is None:
        raise unprocessable("node's device model no longer exists")
    keys = {port_key(p.group, p.number) for p in expand_ports(model)}
    if end.port_key not in keys:
        raise unprocessable(f"{name}.port_key {end.port_key!r} is not a port of {node.label}")
    if end.side == "rear" and model.kind != "patch_panel":
        raise unprocessable("rear side is only for patch panels")
    return node


def _used(session: Session, end: CableEnd) -> bool:
    return (
        session.scalar(
            select(Cable.id).where(
                or_(
                    (Cable.a_node_id == end.node_id)
                    & (Cable.a_port_key == end.port_key)
                    & (Cable.a_side == end.side),
                    (Cable.b_node_id == end.node_id)
                    & (Cable.b_port_key == end.port_key)
                    & (Cable.b_side == end.side),
                )
            )
        )
        is not None
    )


def _find(session: Session, end: End) -> tuple[Cable, End] | None:
    """The cable on this end and its far end."""
    node_id, key, side = end
    cable = session.scalar(
        select(Cable).where(
            or_(
                (Cable.a_node_id == node_id) & (Cable.a_port_key == key) & (Cable.a_side == side),
                (Cable.b_node_id == node_id) & (Cable.b_port_key == key) & (Cable.b_side == side),
            )
        )
    )
    if cable is None:
        return None
    return cable, (cable.b if cable.a == end else cable.a)


def _trace(session: Session, node_id: int, key: str) -> tuple[list[End], list[int], bool]:
    start: End = (node_id, key, "front")
    hops: list[End] = [start]
    ids: list[int] = []
    current = start
    while len(hops) < MAX_HOPS:
        found = _find(session, current)
        if found is None:
            return hops, ids, False
        cable, far = found
        ids.append(cable.id)
        hops.append(far)
        far_node = session.get(Node, far[0])
        if far_node is None or not _is_panel(session, far_node):
            return hops, ids, True
        current = (far[0], far[1], "rear" if far[2] == "front" else "front")
        hops.append(current)
    return hops, ids, False


def _sync_path_links(session: Session, cable: Cable) -> None:
    """Make sure a completed panel path has one Map link between its two end nodes."""
    for end in (cable.a, cable.b):
        node = session.get(Node, end[0])
        if node is None or _is_panel(session, node):
            continue
        hops, ids, complete = _trace(session, end[0], end[1])
        if not complete or len(ids) < 2:
            continue
        cables = [session.get(Cable, i) for i in ids]
        if any(c is not None and c.link_id is not None for c in cables):
            continue
        far = hops[-1][0]
        if far == end[0]:
            continue
        panel = session.get(Node, hops[1][0])
        link = Link(
            canvas_id=cable.canvas_id,
            source_id=end[0],
            target_id=far,
            kind=LinkKind.ethernet,
            label=f"via {panel.label if panel else 'panel'}"[:120],
        )
        session.add(link)
        session.flush()
        last = cables[-1]
        if last is not None:
            last.link_id = link.id
        return


def _drop_path_links(session: Session, cable: Cable) -> None:
    """Remove panel-path links that run through a cable that is about to go."""
    for end in (cable.a, cable.b):
        node = session.get(Node, end[0])
        if node is None or _is_panel(session, node):
            continue
        _, ids, complete = _trace(session, end[0], end[1])
        if not complete or cable.id not in ids:
            continue
        for cid in ids:
            other = session.get(Cable, cid)
            if other is None or other.id == cable.id or other.link_id is None:
                continue
            link = session.get(Link, other.link_id)
            other.link_id = None
            if link is not None and link.label.startswith("via "):
                session.delete(link)


@router.get("/canvases/{canvas_id}/cables", response_model=list[CableRead])
def list_cables(canvas_id: int, session: SessionDep) -> list[CableRead]:
    get_or_404(session, Canvas, canvas_id)
    rows = session.scalars(select(Cable).where(Cable.canvas_id == canvas_id).order_by(Cable.id))
    return [_read(session, c) for c in rows]


@router.post("/canvases/{canvas_id}/cables", response_model=CableRead, status_code=201)
def create_cable(
    canvas_id: int, body: CableCreate, session: SessionDep, _user: UserDep
) -> CableRead:
    get_or_404(session, Canvas, canvas_id)
    a_node = _validate_end(session, canvas_id, body.a, "a")
    b_node = _validate_end(session, canvas_id, body.b, "b")
    if (body.a.node_id, body.a.port_key, body.a.side) == (
        body.b.node_id,
        body.b.port_key,
        body.b.side,
    ):
        raise unprocessable("a cable cannot connect a port to itself")
    if _used(session, body.a) or _used(session, body.b):
        raise HTTPException(status_code=409, detail="port already cabled")

    cable = Cable(
        canvas_id=canvas_id,
        a_node_id=body.a.node_id,
        a_port_key=body.a.port_key,
        a_side=body.a.side,
        b_node_id=body.b.node_id,
        b_port_key=body.b.port_key,
        b_side=body.b.side,
        label=body.label,
        color=body.color,
    )
    session.add(cable)
    if a_node.id != b_node.id and not (_is_panel(session, a_node) or _is_panel(session, b_node)):
        link = Link(
            canvas_id=canvas_id,
            source_id=a_node.id,
            target_id=b_node.id,
            kind=LinkKind.ethernet,
            label=_auto_label(a_node, body.a.port_key, b_node, body.b.port_key),
        )
        session.add(link)
        session.flush()
        cable.link_id = link.id
    session.flush()
    _sync_path_links(session, cable)
    session.commit()
    return _read(session, cable)


@router.patch("/cables/{cable_id}", response_model=CableRead)
def update_cable(
    cable_id: int, body: CableUpdate, session: SessionDep, _user: UserDep
) -> CableRead:
    cable = get_or_404(session, Cable, cable_id)
    data = body.model_dump(exclude_unset=True)
    if data.get("label") is None:
        data.pop("label", None)
    if data.get("color") is None:
        data.pop("color", None)
    if "label" in data and cable.link_id is not None:
        link = session.get(Link, cable.link_id)
        a = session.get(Node, cable.a_node_id)
        b = session.get(Node, cable.b_node_id)
        if link is not None and a is not None and b is not None:
            auto = _auto_label(a, cable.a_port_key, b, cable.b_port_key)
            if link.label in (auto, cable.label) and data["label"]:
                link.label = data["label"]
    for key, value in data.items():
        setattr(cable, key, value)
    session.commit()
    return _read(session, cable)


@router.delete("/cables/{cable_id}", status_code=204)
def delete_cable(cable_id: int, session: SessionDep, _user: UserDep) -> Response:
    cable = get_or_404(session, Cable, cable_id)
    _drop_path_links(session, cable)
    link = session.get(Link, cable.link_id) if cable.link_id is not None else None
    bond = session.get(Bond, cable.bond_id) if cable.bond_id is not None else None
    cable.bond_id = None
    session.delete(cable)
    session.flush()
    if link is not None:
        session.delete(link)
    if bond is not None:
        left = session.scalar(
            select(func.count()).select_from(Cable).where(Cable.bond_id == bond.id)
        )
        if (left or 0) < 2:
            dissolve_bond(session, bond)
        else:
            relabel_bond(session, bond)
    session.commit()
    return Response(status_code=204)


@router.get("/nodes/{node_id}/ports/{group}/{number}/trace", response_model=CableTrace)
def trace_cable(node_id: int, group: str, number: int, session: SessionDep) -> CableTrace:
    get_or_404(session, Node, node_id)
    hops, ids, complete = _trace(session, node_id, port_key(group, number))
    labels: dict[int, str] = {}
    out = []
    for node, key, side in hops:
        if node not in labels:
            n = session.get(Node, node)
            labels[node] = n.label if n else ""
        out.append(TraceHop(node_id=node, node_label=labels[node], port_key=key, side=side))  # type: ignore[arg-type]
    return CableTrace(hops=out, cable_ids=ids, complete=complete)
