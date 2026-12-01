from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Request, Response
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from gridhaven import floor_images
from gridhaven.api.deps import PrincipalDep, SessionDep, UserDep, get_or_404, unprocessable
from gridhaven.config import get_settings
from gridhaven.models import Canvas, Check, CheckState, FloorPin, FloorPlan, Node, Rack
from gridhaven.schemas.floor_plan import (
    FloorPinCreate,
    FloorPinOut,
    FloorPinUpdate,
    FloorPlanCreate,
    FloorPlanOut,
    FloorPlanUpdate,
)

router = APIRouter(tags=["floor-plans"])


def _node_states(session: SessionDep, node_ids: list[int]) -> dict[int, str]:
    """Worst state of each node's enabled checks (same rule as the canvas status)."""
    if not node_ids:
        return {}
    rows = session.execute(
        select(Check.node_id, Check.last_state).where(
            Check.node_id.in_(node_ids), Check.enabled.is_(True)
        )
    ).all()
    states: dict[int, set[CheckState]] = {}
    for node_id, state in rows:
        states.setdefault(node_id, set()).add(state)
    out: dict[int, str] = {}
    for node_id, items in states.items():
        if CheckState.down in items:
            out[node_id] = "down"
        elif CheckState.unknown in items:
            out[node_id] = "unknown"
        else:
            out[node_id] = "up"
    return out


def _pin_out(pin: FloorPin, states: dict[int, str]) -> FloorPinOut:
    node, rack = pin.node, pin.rack
    return FloorPinOut(
        id=pin.id,
        floor_plan_id=pin.floor_plan_id,
        node_id=pin.node_id,
        rack_id=pin.rack_id,
        x=pin.x,
        y=pin.y,
        label=pin.label,
        target_label=node.label if node is not None else rack.name if rack is not None else "",
        target_type="node" if pin.node_id is not None else "rack",
        node_type=node.type.value if node is not None else None,
        status=states.get(pin.node_id) if pin.node_id is not None else None,  # type: ignore[arg-type]
    )


def _out(session: SessionDep, plan: FloorPlan) -> FloorPlanOut:
    states = _node_states(session, [p.node_id for p in plan.pins if p.node_id is not None])
    has_image = plan.image_file is not None
    version = int(plan.updated_at.replace(tzinfo=None).timestamp()) if plan.updated_at else 0
    return FloorPlanOut(
        id=plan.id,
        canvas_id=plan.canvas_id,
        name=plan.name,
        notes=plan.notes,
        has_image=has_image,
        image_url=f"/api/floor-plans/{plan.id}/image?v={version}" if has_image else None,
        image_mime=plan.image_mime,
        image_width=plan.image_width,
        image_height=plan.image_height,
        pins=[_pin_out(p, states) for p in plan.pins],
        created_at=plan.created_at,
        updated_at=plan.updated_at,
    )


def _commit(session: SessionDep) -> None:
    try:
        session.commit()
    except IntegrityError as exc:
        session.rollback()
        raise HTTPException(
            status_code=409, detail="a floor plan with this name already exists"
        ) from exc


@router.get("/floor-plans", response_model=list[FloorPlanOut])
def list_plans(
    session: SessionDep, _principal: PrincipalDep, canvas_id: Annotated[int, Query()]
) -> list[FloorPlanOut]:
    stmt = (
        select(FloorPlan)
        .where(FloorPlan.canvas_id == canvas_id)
        .order_by(FloorPlan.name, FloorPlan.id)
    )
    return [_out(session, p) for p in session.scalars(stmt)]


@router.post("/floor-plans", response_model=FloorPlanOut, status_code=201)
def create_plan(body: FloorPlanCreate, session: SessionDep, _user: UserDep) -> FloorPlanOut:
    if session.get(Canvas, body.canvas_id) is None:
        raise unprocessable(f"Canvas {body.canvas_id} not found")
    plan = FloorPlan(**body.model_dump())
    session.add(plan)
    _commit(session)
    session.refresh(plan)
    return _out(session, plan)


@router.get("/floor-plans/{plan_id}", response_model=FloorPlanOut)
def get_plan(plan_id: int, session: SessionDep, _principal: PrincipalDep) -> FloorPlanOut:
    return _out(session, get_or_404(session, FloorPlan, plan_id))


@router.patch("/floor-plans/{plan_id}", response_model=FloorPlanOut)
def update_plan(
    plan_id: int, body: FloorPlanUpdate, session: SessionDep, _user: UserDep
) -> FloorPlanOut:
    plan = get_or_404(session, FloorPlan, plan_id)
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(plan, field, value)
    _commit(session)
    session.refresh(plan)
    return _out(session, plan)


@router.delete("/floor-plans/{plan_id}", status_code=204)
def delete_plan(plan_id: int, session: SessionDep, _user: UserDep) -> Response:
    plan = get_or_404(session, FloorPlan, plan_id)
    filename = plan.image_file
    session.delete(plan)
    session.commit()
    floor_images.remove(get_settings().data_dir, filename)
    return Response(status_code=204)


async def _read_capped(request: Request, cap: int) -> bytes:
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > cap:
        raise HTTPException(status_code=413, detail=f"image is larger than {cap} bytes")
    chunks: list[bytes] = []
    size = 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > cap:
            raise HTTPException(status_code=413, detail=f"image is larger than {cap} bytes")
        chunks.append(chunk)
    return b"".join(chunks)


@router.put("/floor-plans/{plan_id}/image", response_model=FloorPlanOut)
async def put_image(
    plan_id: int, request: Request, session: SessionDep, _user: UserDep
) -> FloorPlanOut:
    plan = get_or_404(session, FloorPlan, plan_id)
    mime = request.headers.get("content-type", "").split(";")[0].strip().lower()
    if mime not in floor_images.ALLOWED_MIMES:
        raise HTTPException(
            status_code=415, detail="Content-Type must be image/png, image/jpeg or image/svg+xml"
        )
    settings = get_settings()
    data = await _read_capped(request, settings.floor_plan_max_bytes)
    try:
        image = floor_images.process(data, mime)
    except floor_images.ImageError as exc:
        raise HTTPException(status_code=415, detail=str(exc)) from exc
    previous = plan.image_file
    plan.image_file = floor_images.store(settings.data_dir, plan.id, image)
    plan.image_mime = image.mime
    plan.image_width = image.width
    plan.image_height = image.height
    session.commit()
    floor_images.remove(settings.data_dir, previous)
    session.refresh(plan)
    return _out(session, plan)


@router.get("/floor-plans/{plan_id}/image")
def get_image(plan_id: int, session: SessionDep, _principal: PrincipalDep) -> Response:
    plan = get_or_404(session, FloorPlan, plan_id)
    data = floor_images.read(get_settings().data_dir, plan.image_file) if plan.image_file else None
    if data is None or plan.image_mime is None:
        raise HTTPException(status_code=404, detail="floor plan has no image")
    headers = {"X-Content-Type-Options": "nosniff"}
    if plan.image_mime == "image/svg+xml":
        headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'"
    return Response(content=data, media_type=plan.image_mime, headers=headers)


@router.delete("/floor-plans/{plan_id}/image", status_code=204)
def delete_image(plan_id: int, session: SessionDep, _user: UserDep) -> Response:
    plan = get_or_404(session, FloorPlan, plan_id)
    filename = plan.image_file
    plan.image_file = plan.image_mime = plan.image_width = plan.image_height = None
    session.commit()
    floor_images.remove(get_settings().data_dir, filename)
    return Response(status_code=204)


@router.post("/floor-plans/{plan_id}/pins", response_model=FloorPinOut, status_code=201)
def create_pin(
    plan_id: int, body: FloorPinCreate, session: SessionDep, _user: UserDep
) -> FloorPinOut:
    plan = get_or_404(session, FloorPlan, plan_id)
    target: Node | Rack
    if body.node_id is not None:
        target = get_or_404(session, Node, body.node_id)
        existing = FloorPin.node_id == target.id
        name = target.label
    else:
        assert body.rack_id is not None
        target = get_or_404(session, Rack, body.rack_id)
        existing = FloorPin.rack_id == target.id
        name = target.name
    if target.canvas_id != plan.canvas_id:
        raise unprocessable(f"{name} belongs to a different canvas than {plan.name}")
    if session.scalar(select(FloorPin.id).where(FloorPin.floor_plan_id == plan.id, existing)):
        raise HTTPException(status_code=409, detail=f"{name} is already pinned on {plan.name}")
    pin = FloorPin(floor_plan_id=plan.id, **body.model_dump())
    session.add(pin)
    _commit(session)
    session.refresh(pin)
    return _pin_out(pin, _node_states(session, [pin.node_id] if pin.node_id else []))


def _pin_or_404(session: SessionDep, pin_id: int) -> FloorPin:
    return get_or_404(session, FloorPin, pin_id)


@router.patch("/floor-pins/{pin_id}", response_model=FloorPinOut)
def update_pin(
    pin_id: int, body: FloorPinUpdate, session: SessionDep, _user: UserDep
) -> FloorPinOut:
    pin = _pin_or_404(session, pin_id)
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(pin, field, value)
    session.commit()
    session.refresh(pin)
    return _pin_out(pin, _node_states(session, [pin.node_id] if pin.node_id else []))


@router.delete("/floor-pins/{pin_id}", status_code=204)
def delete_pin(pin_id: int, session: SessionDep, _user: UserDep) -> Response:
    session.delete(_pin_or_404(session, pin_id))
    session.commit()
    return Response(status_code=204)
