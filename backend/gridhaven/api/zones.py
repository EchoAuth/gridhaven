from fastapi import APIRouter, Response
from sqlalchemy import select

from gridhaven.api.deps import SessionDep, get_or_404, unprocessable
from gridhaven.models import Canvas, Zone
from gridhaven.schemas import ZoneCreate, ZoneRead, ZoneUpdate
from gridhaven.schemas.canvas import check_zone_vlan

router = APIRouter(tags=["zones"])


@router.get("/canvases/{canvas_id}/zones", response_model=list[ZoneRead])
def list_zones(canvas_id: int, session: SessionDep) -> list[Zone]:
    get_or_404(session, Canvas, canvas_id)
    return list(session.scalars(select(Zone).where(Zone.canvas_id == canvas_id).order_by(Zone.id)))


@router.post("/canvases/{canvas_id}/zones", response_model=ZoneRead, status_code=201)
def create_zone(canvas_id: int, body: ZoneCreate, session: SessionDep) -> Zone:
    get_or_404(session, Canvas, canvas_id)
    zone = Zone(canvas_id=canvas_id, **body.model_dump())
    session.add(zone)
    session.commit()
    return zone


@router.get("/zones/{zone_id}", response_model=ZoneRead)
def get_zone(zone_id: int, session: SessionDep) -> Zone:
    return get_or_404(session, Zone, zone_id)


@router.patch("/zones/{zone_id}", response_model=ZoneRead)
def update_zone(zone_id: int, body: ZoneUpdate, session: SessionDep) -> Zone:
    zone = get_or_404(session, Zone, zone_id)
    data = body.model_dump(exclude_unset=True)
    kind = data.get("kind", zone.kind)
    if kind != "vlan" and "vlan_id" not in data:
        data["vlan_id"] = None  # leaving vlan kind clears the id
    vlan_id = data.get("vlan_id", zone.vlan_id)
    try:
        check_zone_vlan(kind, vlan_id)
    except ValueError as exc:
        raise unprocessable(str(exc)) from exc
    for key, value in data.items():
        setattr(zone, key, value)
    session.commit()
    return zone


@router.delete("/zones/{zone_id}", status_code=204)
def delete_zone(zone_id: int, session: SessionDep) -> Response:
    session.delete(get_or_404(session, Zone, zone_id))
    session.commit()
    return Response(status_code=204)
