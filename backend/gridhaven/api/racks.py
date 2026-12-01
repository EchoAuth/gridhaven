from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Response
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from gridhaven.api.deps import SessionDep, UserDep, get_or_404, unprocessable
from gridhaven.catalog.loader import load_builtin
from gridhaven.models import Canvas, DeviceModel, Node, Rack, RackUnit
from gridhaven.schemas.rack import (
    RackCreate,
    RackOut,
    RackUnitCreate,
    RackUnitOut,
    RackUnitUpdate,
    RackUpdate,
)

router = APIRouter(tags=["racks"])


def _unit_out(unit: RackUnit) -> RackUnitOut:
    node = unit.node
    return RackUnitOut(
        id=unit.id,
        rack_id=unit.rack_id,
        node_id=unit.node_id,
        node_label=node.label,
        node_type=node.type.value,
        model_slug=node.model_slug,
        position_u=unit.position_u,
        height_u=unit.height_u,
        top_u=unit.position_u + unit.height_u - 1,
        face=unit.face,  # type: ignore[arg-type]
        power_draw_w=unit.power_draw_w,
    )


def _out(rack: Rack) -> RackOut:
    units = [_unit_out(u) for u in rack.units]
    used = sum(u.height_u for u in units)
    draw = sum(u.power_draw_w for u in units if u.power_draw_w is not None)
    budget = rack.power_budget_w
    return RackOut(
        id=rack.id,
        canvas_id=rack.canvas_id,
        name=rack.name,
        location=rack.location,
        height_u=rack.height_u,
        power_budget_w=budget,
        notes=rack.notes,
        units=units,
        used_u=used,
        free_u=max(rack.height_u - used, 0),
        power_draw_w=draw,
        power_over_budget=budget is not None and draw > budget,
        created_at=rack.created_at,
        updated_at=rack.updated_at,
    )


def _duplicate() -> HTTPException:
    return HTTPException(status_code=409, detail="a rack with this name already exists")


def _commit(session: SessionDep) -> None:
    try:
        session.commit()
    except IntegrityError as exc:
        session.rollback()
        raise _duplicate() from exc


def _model_height(session: SessionDep, node: Node) -> int:
    """U height from the node's model (built-in catalog, then custom row); 1 if unknown or 0."""
    if not node.model_slug:
        return 1
    builtin = load_builtin().get(node.model_slug)
    if builtin is not None:
        height = builtin.height_u
    else:
        row = session.scalar(select(DeviceModel).where(DeviceModel.slug == node.model_slug))
        height = row.height_u if row is not None else 0
    return min(height, 10) if height >= 1 else 1


def _check_placement(
    rack: Rack, node: Node, position: int, height: int, face: str, skip_id: int | None
) -> None:
    top = position + height - 1
    if top > rack.height_u:
        raise unprocessable(
            f"{node.label} would occupy U{position}-U{top}, above the top of "
            f"{rack.name} ({rack.height_u}U)"
        )
    for other in rack.units:
        if other.id == skip_id or other.face != face:
            continue
        other_top = other.position_u + other.height_u - 1
        if position <= other_top and other.position_u <= top:
            raise unprocessable(
                f"U{position}-U{top} on the {face} overlaps {other.node.label} "
                f"(U{other.position_u}-U{other_top})"
            )


@router.get("/racks", response_model=list[RackOut])
def list_racks(session: SessionDep, canvas_id: Annotated[int, Query()]) -> list[RackOut]:
    stmt = select(Rack).where(Rack.canvas_id == canvas_id).order_by(Rack.name, Rack.id)
    return [_out(r) for r in session.scalars(stmt)]


@router.post("/racks", response_model=RackOut, status_code=201)
def create_rack(body: RackCreate, session: SessionDep, _user: UserDep) -> RackOut:
    get_or_404(session, Canvas, body.canvas_id)
    rack = Rack(**body.model_dump())
    session.add(rack)
    _commit(session)
    session.refresh(rack)
    return _out(rack)


@router.get("/racks/{rack_id}", response_model=RackOut)
def get_rack(rack_id: int, session: SessionDep) -> RackOut:
    return _out(get_or_404(session, Rack, rack_id))


@router.patch("/racks/{rack_id}", response_model=RackOut)
def update_rack(rack_id: int, body: RackUpdate, session: SessionDep, _user: UserDep) -> RackOut:
    rack = get_or_404(session, Rack, rack_id)
    changes = body.model_dump(exclude_unset=True)
    new_height = changes.get("height_u")
    if new_height is not None:
        for unit in rack.units:
            if unit.position_u + unit.height_u - 1 > new_height:
                raise unprocessable(
                    f"cannot shrink {rack.name} to {new_height}U: {unit.node.label} "
                    f"reaches U{unit.position_u + unit.height_u - 1}"
                )
    for field, value in changes.items():
        setattr(rack, field, value)
    _commit(session)
    session.refresh(rack)
    return _out(rack)


@router.delete("/racks/{rack_id}", status_code=204)
def delete_rack(rack_id: int, session: SessionDep, _user: UserDep) -> Response:
    session.delete(get_or_404(session, Rack, rack_id))
    session.commit()
    return Response(status_code=204)


def _unit_or_404(session: SessionDep, rack_id: int, unit_id: int) -> tuple[Rack, RackUnit]:
    rack = get_or_404(session, Rack, rack_id)
    unit = session.get(RackUnit, unit_id)
    if unit is None or unit.rack_id != rack.id:
        raise HTTPException(status_code=404, detail=f"RackUnit {unit_id} not found")
    return rack, unit


@router.post("/racks/{rack_id}/units", response_model=RackUnitOut, status_code=201)
def mount_unit(
    rack_id: int, body: RackUnitCreate, session: SessionDep, _user: UserDep
) -> RackUnitOut:
    rack = get_or_404(session, Rack, rack_id)
    node = get_or_404(session, Node, body.node_id)
    if node.canvas_id != rack.canvas_id:
        raise unprocessable(f"{node.label} belongs to a different canvas than {rack.name}")
    mounted = session.scalar(select(RackUnit.id).where(RackUnit.node_id == node.id))
    if mounted is not None:
        raise HTTPException(status_code=409, detail=f"{node.label} is already mounted in a rack")
    height = body.height_u if body.height_u is not None else _model_height(session, node)
    _check_placement(rack, node, body.position_u, height, body.face, None)
    unit = RackUnit(
        rack_id=rack.id,
        node_id=node.id,
        position_u=body.position_u,
        height_u=height,
        face=body.face,
        power_draw_w=body.power_draw_w,
    )
    session.add(unit)
    _commit(session)
    session.refresh(unit)
    return _unit_out(unit)


@router.patch("/racks/{rack_id}/units/{unit_id}", response_model=RackUnitOut)
def update_unit(
    rack_id: int, unit_id: int, body: RackUnitUpdate, session: SessionDep, _user: UserDep
) -> RackUnitOut:
    rack, unit = _unit_or_404(session, rack_id, unit_id)
    changes = body.model_dump(exclude_unset=True)
    position = changes.get("position_u", unit.position_u)
    height = changes.get("height_u", unit.height_u)
    face = changes.get("face", unit.face)
    _check_placement(rack, unit.node, position, height, face, unit.id)
    for field, value in changes.items():
        setattr(unit, field, value)
    _commit(session)
    session.refresh(unit)
    return _unit_out(unit)


@router.delete("/racks/{rack_id}/units/{unit_id}", status_code=204)
def unmount_unit(rack_id: int, unit_id: int, session: SessionDep, _user: UserDep) -> Response:
    _, unit = _unit_or_404(session, rack_id, unit_id)
    session.delete(unit)
    session.commit()
    return Response(status_code=204)
