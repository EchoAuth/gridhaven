from fastapi import APIRouter, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from gridhaven.api.cables import _is_panel, dissolve_bond, relabel_bond, restore_link
from gridhaven.api.deps import SessionDep, UserDep, get_or_404, unprocessable
from gridhaven.models import Bond, Cable, Canvas, Link, LinkKind, Node
from gridhaven.schemas import BondCreate, BondRead, BondUpdate

router = APIRouter(tags=["bonds"])


def _read(session: Session, bond: Bond) -> BondRead:
    ids = session.scalars(select(Cable.id).where(Cable.bond_id == bond.id).order_by(Cable.id))
    return BondRead(
        id=bond.id,
        canvas_id=bond.canvas_id,
        a_node_id=bond.a_node_id,
        b_node_id=bond.b_node_id,
        name=bond.name,
        mode=bond.mode,  # type: ignore[arg-type]
        link_id=bond.link_id,
        cable_ids=sorted(ids),
        created_at=bond.created_at,
        updated_at=bond.updated_at,
    )


def _members(
    session: Session, canvas_id: int, cable_ids: list[int], bond_id: int | None
) -> tuple[list[Cable], tuple[int, int]]:
    """Validate a member set; returns the cables and their ordered node pair."""
    ids = sorted(set(cable_ids))
    if len(ids) < 2:
        raise unprocessable("a bond needs at least 2 distinct cables")
    cables: list[Cable] = []
    for cid in ids:
        cable = session.get(Cable, cid)
        if cable is None or cable.canvas_id != canvas_id:
            raise unprocessable(f"cable {cid} does not exist on this canvas")
        cables.append(cable)
    pairs = set()
    for cable in cables:
        for node_id in (cable.a_node_id, cable.b_node_id):
            node = session.get(Node, node_id)
            if node is not None and _is_panel(session, node):
                raise unprocessable(f"cable {cable.id} has a patch-panel end")
        pairs.add(tuple(sorted((cable.a_node_id, cable.b_node_id))))
    if len(pairs) != 1:
        raise unprocessable("cables must all join the same two devices")
    a, b = next(iter(pairs))
    if a == b:
        raise unprocessable("cables must join two different devices")
    for cable in cables:
        if cable.bond_id is not None and cable.bond_id != bond_id:
            raise HTTPException(status_code=409, detail="cable already in a bond")
    return cables, (a, b)


@router.get("/canvases/{canvas_id}/bonds", response_model=list[BondRead])
def list_bonds(canvas_id: int, session: SessionDep) -> list[BondRead]:
    get_or_404(session, Canvas, canvas_id)
    rows = session.scalars(select(Bond).where(Bond.canvas_id == canvas_id).order_by(Bond.id))
    return [_read(session, b) for b in rows]


def _drop_own_link(session: Session, cable: Cable) -> None:
    link = session.get(Link, cable.link_id) if cable.link_id is not None else None
    cable.link_id = None
    session.flush()
    if link is not None:
        session.delete(link)


@router.post("/canvases/{canvas_id}/bonds", response_model=BondRead, status_code=201)
def create_bond(canvas_id: int, body: BondCreate, session: SessionDep, _user: UserDep) -> BondRead:
    get_or_404(session, Canvas, canvas_id)
    cables, (a, b) = _members(session, canvas_id, body.cable_ids, None)
    bond = Bond(canvas_id=canvas_id, a_node_id=a, b_node_id=b, name=body.name, mode=body.mode)
    session.add(bond)
    session.flush()
    for cable in cables:
        _drop_own_link(session, cable)
        cable.bond_id = bond.id
    link = Link(
        canvas_id=canvas_id,
        source_id=a,
        target_id=b,
        kind=LinkKind.ethernet,
        label=f"{bond.name} ({len(cables)}x)"[:120],
    )
    session.add(link)
    session.flush()
    bond.link_id = link.id
    session.commit()
    return _read(session, bond)


@router.patch("/bonds/{bond_id}", response_model=BondRead)
def update_bond(bond_id: int, body: BondUpdate, session: SessionDep, _user: UserDep) -> BondRead:
    bond = get_or_404(session, Bond, bond_id)
    data = body.model_dump(exclude_unset=True)
    if "cable_ids" in data:
        cables, (a, b) = _members(session, bond.canvas_id, data["cable_ids"], bond.id)
        keep = {c.id for c in cables}
        old = list(session.scalars(select(Cable).where(Cable.bond_id == bond.id)))
        for cable in old:
            if cable.id not in keep:
                cable.bond_id = None
                restore_link(session, cable)
        for cable in cables:
            if cable.bond_id is None:
                _drop_own_link(session, cable)
                cable.bond_id = bond.id
        if (a, b) != (bond.a_node_id, bond.b_node_id):
            bond.a_node_id, bond.b_node_id = a, b
            link = session.get(Link, bond.link_id) if bond.link_id is not None else None
            if link is not None:
                link.source_id, link.target_id = a, b
    if "name" in data:
        bond.name = data["name"]
    if "mode" in data:
        bond.mode = data["mode"]
    session.flush()
    relabel_bond(session, bond)
    session.commit()
    return _read(session, bond)


@router.delete("/bonds/{bond_id}", status_code=204)
def delete_bond(bond_id: int, session: SessionDep, _user: UserDep) -> Response:
    bond = get_or_404(session, Bond, bond_id)
    dissolve_bond(session, bond)
    session.commit()
    return Response(status_code=204)
