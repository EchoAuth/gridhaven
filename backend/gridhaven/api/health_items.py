from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from gridhaven.api.deps import SessionDep, UserDep, get_or_404, unprocessable
from gridhaven.db import utcnow
from gridhaven.health import SEVERITY, evaluate_item
from gridhaven.models import Canvas, HealthItem, HealthKind, HealthState, Node
from gridhaven.schemas import (
    HealthCounts,
    HealthDeviceGroup,
    HealthIngestResult,
    HealthItemCreate,
    HealthItemOut,
    HealthItemUpdate,
    HealthObservationBatch,
)
from gridhaven.schemas.health import DATA_SCHEMAS

router = APIRouter(tags=["health"])

PROBLEMS = (HealthState.warn, HealthState.degraded)


def _now() -> datetime:
    return utcnow()


def _clean(kind: HealthKind, data: dict[str, Any]) -> dict[str, Any]:
    """Validate against the kind's schema; store the normalised JSON form."""
    try:
        return DATA_SCHEMAS[kind].model_validate(data).model_dump(mode="json", exclude_none=True)
    except ValidationError as exc:
        first = exc.errors()[0]
        where = ".".join(str(p) for p in first["loc"])
        raise unprocessable(f"invalid {kind.value} data: {where}: {first['msg']}") from exc


def _refresh(item: HealthItem, now: datetime) -> None:
    item.state, item.detail = evaluate_item(item, now)


def _out(item: HealthItem, now: datetime) -> HealthItemOut:
    out = HealthItemOut.model_validate(item)
    out.state, out.detail = evaluate_item(item, now)
    return out


def _duplicate() -> HTTPException:
    return HTTPException(status_code=409, detail="health item already exists")


@router.get("/health-items", response_model=list[HealthItemOut])
def list_items(
    session: SessionDep,
    canvas_id: Annotated[int | None, Query()] = None,
    node_id: Annotated[int | None, Query()] = None,
    kind: Annotated[HealthKind | None, Query()] = None,
    problems: Annotated[bool, Query()] = False,
) -> list[HealthItemOut]:
    now = _now()
    stmt = select(HealthItem).order_by(HealthItem.id)
    if canvas_id is not None:
        stmt = stmt.join(Node, Node.id == HealthItem.node_id).where(Node.canvas_id == canvas_id)
    if node_id is not None:
        stmt = stmt.where(HealthItem.node_id == node_id)
    if kind is not None:
        stmt = stmt.where(HealthItem.kind == kind)
    out = [_out(i, now) for i in session.scalars(stmt)]
    return [o for o in out if o.state in PROBLEMS] if problems else out


@router.get("/health-items/summary", response_model=list[HealthDeviceGroup])
def summary(
    session: SessionDep,
    canvas_id: Annotated[int | None, Query()] = None,
    problems: Annotated[bool, Query()] = False,
) -> list[HealthDeviceGroup]:
    now = _now()
    stmt = (
        select(HealthItem, Node, Canvas)
        .join(Node, Node.id == HealthItem.node_id)
        .join(Canvas, Canvas.id == Node.canvas_id)
        .order_by(HealthItem.id)
    )
    if canvas_id is not None:
        stmt = stmt.where(Node.canvas_id == canvas_id)
    groups: dict[int, tuple[Node, Canvas, list[HealthItemOut]]] = {}
    for item, node, canvas in session.execute(stmt):
        out = _out(item, now)
        if problems and out.state not in PROBLEMS:
            continue
        groups.setdefault(node.id, (node, canvas, []))[2].append(out)
    result: list[HealthDeviceGroup] = []
    for node, canvas, items in groups.values():
        items.sort(key=lambda i: (SEVERITY[i.state], i.name.lower(), i.id))
        counts = HealthCounts()
        for i in items:
            setattr(counts, i.state.value, getattr(counts, i.state.value) + 1)
        result.append(
            HealthDeviceGroup(
                node_id=node.id,
                node_name=node.label,
                node_type=node.type.value,
                canvas_id=canvas.id,
                canvas_name=canvas.name,
                state=items[0].state,
                counts=counts,
                items=items,
            )
        )
    result.sort(key=lambda g: (SEVERITY[g.state], g.node_name.lower(), g.node_id))
    return result


@router.post("/health-items", response_model=HealthItemOut, status_code=201)
def create_item(body: HealthItemCreate, session: SessionDep, _user: UserDep) -> HealthItemOut:
    get_or_404(session, Node, body.node_id)
    data = _clean(body.kind, body.data)
    exists = session.scalar(
        select(HealthItem.id).where(
            HealthItem.node_id == body.node_id,
            HealthItem.kind == body.kind,
            HealthItem.name == body.name,
            HealthItem.source == "manual",
        )
    )
    if exists is not None:
        raise _duplicate()
    now = _now()
    item = HealthItem(
        node_id=body.node_id,
        kind=body.kind,
        name=body.name,
        source="manual",
        data=data,
        warn_override=body.warn_override,
        crit_override=body.crit_override,
    )
    _refresh(item, now)
    session.add(item)
    try:
        session.commit()
    except IntegrityError as exc:
        session.rollback()
        raise _duplicate() from exc
    session.refresh(item)
    return _out(item, now)


@router.patch("/health-items/{item_id}", response_model=HealthItemOut)
def update_item(
    item_id: int, body: HealthItemUpdate, session: SessionDep, _user: UserDep
) -> HealthItemOut:
    item = get_or_404(session, HealthItem, item_id)
    changes = body.model_dump(exclude_unset=True)
    if "name" in changes:
        if changes["name"] is None:
            raise unprocessable("name cannot be null")
        item.name = changes["name"]
    if "data" in changes:
        if changes["data"] is None:
            raise unprocessable("data cannot be null")
        item.data = _clean(item.kind, changes["data"])
    for field in ("warn_override", "crit_override"):
        if field in changes:
            setattr(item, field, changes[field])
    now = _now()
    _refresh(item, now)
    try:
        session.commit()
    except IntegrityError as exc:
        session.rollback()
        raise _duplicate() from exc
    session.refresh(item)
    return _out(item, now)


@router.delete("/health-items/{item_id}", status_code=204)
def delete_item(item_id: int, session: SessionDep, _user: UserDep) -> Response:
    session.delete(get_or_404(session, HealthItem, item_id))
    session.commit()
    return Response(status_code=204)


@router.post("/nodes/{node_id}/health/observations", response_model=HealthIngestResult)
def ingest(
    node_id: int, body: HealthObservationBatch, session: SessionDep, _user: UserDep
) -> HealthIngestResult:
    get_or_404(session, Node, node_id)
    source = body.source.strip().lower()
    if not source or source == "manual":
        raise unprocessable("source must not be 'manual'")
    now = _now()
    cleaned = [(i, _clean(i.kind, i.data)) for i in body.items]
    existing = {
        (i.kind, i.name): i
        for i in session.scalars(
            select(HealthItem).where(HealthItem.node_id == node_id, HealthItem.source == source)
        )
    }
    created = updated = 0
    for obs, data in cleaned:
        item = existing.get((obs.kind, obs.name))
        if item is None:
            item = HealthItem(node_id=node_id, kind=obs.kind, name=obs.name, source=source)
            session.add(item)
            existing[(obs.kind, obs.name)] = item
            created += 1
        else:
            updated += 1
        item.data = data
        item.observed_at = obs.observed_at or now
        _refresh(item, now)
    session.commit()
    return HealthIngestResult(created=created, updated=updated)
