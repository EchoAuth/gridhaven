"""Backups, power (UPS) and pending updates: table-first rows with a bulk plugin ingest."""

from collections.abc import Callable
from datetime import datetime
from typing import Annotated, Any, TypeVar

from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from gridhaven.api.deps import SessionDep, UserDep, get_or_404, unprocessable
from gridhaven.db import Base, utcnow
from gridhaven.models import BackupJob, Node, PendingUpdate, UpsDevice
from gridhaven.ops.state import (
    backup_state,
    node_update_state,
    ups_state,
    worst_backup_state,
)
from gridhaven.schemas.ops import (
    BackupJobCreate,
    BackupJobOut,
    BackupJobUpdate,
    BackupNodeSummary,
    BackupObservationBatch,
    OpsIngestResult,
    PendingUpdateCreate,
    PendingUpdateOut,
    PendingUpdateUpdate,
    UpdateNodeSummary,
    UpdateObservationBatch,
    UpsCreate,
    UpsObservationBatch,
    UpsOut,
    UpsUpdate,
)

router = APIRouter()

M = TypeVar("M", bound=Base)
CanvasQ = Annotated[int | None, Query()]
NodeQ = Annotated[int | None, Query()]


def _now() -> datetime:
    return utcnow()


def _duplicate(what: str) -> HTTPException:
    return HTTPException(status_code=409, detail=f"{what} already exists")


def _rows(  # noqa: UP047
    session: Session, model: type[M], canvas_id: int | None, node_id: int | None
) -> list[tuple[M, str]]:
    stmt = (
        select(model, Node.label)
        .join(Node, Node.id == model.node_id)  # type: ignore[attr-defined]
        .order_by(model.id)  # type: ignore[attr-defined]
    )
    if canvas_id is not None:
        stmt = stmt.where(Node.canvas_id == canvas_id)
    if node_id is not None:
        stmt = stmt.where(model.node_id == node_id)  # type: ignore[attr-defined]
    return [(row, label) for row, label in session.execute(stmt)]


def _create(  # noqa: UP047
    session: Session, model: type[M], body: BaseModel, key: dict[str, Any], what: str
) -> M:
    node_id = body.node_id  # type: ignore[attr-defined]
    get_or_404(session, Node, node_id)
    clash = select(model.id).where(  # type: ignore[attr-defined]
        *(getattr(model, k) == v for k, v in key.items()),
        model.node_id == node_id,  # type: ignore[attr-defined]
        model.source == "manual",  # type: ignore[attr-defined]
    )
    if session.scalar(clash) is not None:
        raise _duplicate(what)
    row = model(**body.model_dump(), source="manual")
    session.add(row)
    try:
        session.commit()
    except IntegrityError as exc:
        session.rollback()
        raise _duplicate(what) from exc
    session.refresh(row)
    return row


def _patch(
    session: Session, row: Base, body: BaseModel, required: tuple[str, ...], what: str
) -> None:
    changes = body.model_dump(exclude_unset=True)
    for field, value in changes.items():
        if value is None and field in required:
            raise unprocessable(f"{field} cannot be null")
        setattr(row, field, value)
    try:
        session.commit()
    except IntegrityError as exc:
        session.rollback()
        raise _duplicate(what) from exc
    session.refresh(row)


def _delete(session: Session, model: type[M], row_id: int) -> Response:  # noqa: UP047
    session.delete(get_or_404(session, model, row_id))
    session.commit()
    return Response(status_code=204)


def _label(session: Session, row: Any) -> str:
    node = session.get(Node, row.node_id)
    return node.label if node else ""


def _ingest_source(session: Session, node_id: int, source: str) -> str:
    get_or_404(session, Node, node_id)
    clean = source.strip().lower()
    if not clean or clean == "manual":
        raise unprocessable("source must not be 'manual'")
    return clean


def _upsert(  # noqa: UP047
    session: Session,
    model: type[M],
    node_id: int,
    source: str,
    items: list[Any],
    key: Callable[[Any], tuple[Any, ...]],
    prune: bool,
    stamp: datetime | None,
) -> OpsIngestResult:
    existing = {
        key(r): r
        for r in session.scalars(
            select(model).where(
                model.node_id == node_id,  # type: ignore[attr-defined]
                model.source == source,  # type: ignore[attr-defined]
            )
        )
    }
    created = updated = 0
    seen: set[tuple[Any, ...]] = set()
    for item in items:
        k = key(item)
        seen.add(k)
        row = existing.get(k)
        if row is None:
            row = model(node_id=node_id, source=source)
            session.add(row)
            existing[k] = row
            created += 1
        else:
            updated += 1
        for field, value in item.model_dump().items():
            setattr(row, field, value)
        if stamp is not None and getattr(row, "observed_at", None) is None:
            row.observed_at = stamp  # type: ignore[attr-defined]
    removed = 0
    if prune:
        for k, row in existing.items():
            if k not in seen:
                session.delete(row)
                removed += 1
    session.commit()
    return OpsIngestResult(created=created, updated=updated, removed=removed)


# --- backups -----------------------------------------------------------------------------


def _backup_out(job: BackupJob, label: str, now: datetime) -> BackupJobOut:
    out = BackupJobOut.model_validate(job)
    out.node_label = label
    out.age_hours, out.state = backup_state(
        job.last_status, job.last_run_at, job.max_age_hours, now
    )
    return out


@router.get("/backups", response_model=list[BackupJobOut], tags=["backups"])
def list_backups(
    session: SessionDep,
    canvas_id: CanvasQ = None,
    node_id: NodeQ = None,
    problems: Annotated[bool, Query()] = False,
) -> list[BackupJobOut]:
    now = _now()
    out = [_backup_out(j, label, now) for j, label in _rows(session, BackupJob, canvas_id, node_id)]
    return [o for o in out if o.state in ("warn", "failed")] if problems else out


@router.get("/backups/summary", response_model=list[BackupNodeSummary], tags=["backups"])
def backup_summary(session: SessionDep, canvas_id: CanvasQ = None) -> list[BackupNodeSummary]:
    now = _now()
    groups: dict[int, list[BackupJobOut]] = {}
    for job, label in _rows(session, BackupJob, canvas_id, None):
        groups.setdefault(job.node_id, []).append(_backup_out(job, label, now))
    result = []
    for node_id, jobs in groups.items():
        wins = [j.last_run_at for j in jobs if j.last_status == "success" and j.last_run_at]
        newest = max(
            wins, key=lambda d: d if d.tzinfo else d.replace(tzinfo=now.tzinfo), default=None
        )
        result.append(
            BackupNodeSummary(
                node_id=node_id,
                node_label=jobs[0].node_label,
                jobs=len(jobs),
                newest_success_at=newest,
                worst_state=worst_backup_state(j.state for j in jobs),  # type: ignore[arg-type]
            )
        )
    result.sort(key=lambda s: (s.node_label.lower(), s.node_id))
    return result


@router.post("/backups", response_model=BackupJobOut, status_code=201, tags=["backups"])
def create_backup(body: BackupJobCreate, session: SessionDep, _user: UserDep) -> BackupJobOut:
    job = _create(session, BackupJob, body, {"name": body.name}, "backup job")
    return _backup_out(job, _label(session, job), _now())


@router.patch("/backups/{job_id}", response_model=BackupJobOut, tags=["backups"])
def update_backup(
    job_id: int, body: BackupJobUpdate, session: SessionDep, _user: UserDep
) -> BackupJobOut:
    job = get_or_404(session, BackupJob, job_id)
    required = ("name", "tool", "target", "last_status", "max_age_hours", "notes")
    _patch(session, job, body, required, "backup job")
    return _backup_out(job, _label(session, job), _now())


@router.delete("/backups/{job_id}", status_code=204, tags=["backups"])
def delete_backup(job_id: int, session: SessionDep, _user: UserDep) -> Response:
    return _delete(session, BackupJob, job_id)


@router.post(
    "/nodes/{node_id}/backups/observations", response_model=OpsIngestResult, tags=["backups"]
)
def ingest_backups(
    node_id: int, body: BackupObservationBatch, session: SessionDep, _user: UserDep
) -> OpsIngestResult:
    source = _ingest_source(session, node_id, body.source)
    return _upsert(
        session, BackupJob, node_id, source, body.items, lambda i: (i.name,), False, None
    )


# --- power -------------------------------------------------------------------------------


def _ups_out(ups: UpsDevice, label: str) -> UpsOut:
    out = UpsOut.model_validate(ups)
    out.node_label = label
    out.state = ups_state(  # type: ignore[assignment]
        on_battery=ups.on_battery,
        load_pct=ups.load_pct,
        runtime_s=ups.runtime_s,
        battery_pct=ups.battery_pct,
        warn_runtime_s=ups.warn_runtime_s,
    )
    return out


@router.get("/ups", response_model=list[UpsOut], tags=["power"])
def list_ups(session: SessionDep, canvas_id: CanvasQ = None, node_id: NodeQ = None) -> list[UpsOut]:
    return [_ups_out(u, label) for u, label in _rows(session, UpsDevice, canvas_id, node_id)]


@router.post("/ups", response_model=UpsOut, status_code=201, tags=["power"])
def create_ups(body: UpsCreate, session: SessionDep, _user: UserDep) -> UpsOut:
    ups = _create(session, UpsDevice, body, {"name": body.name}, "UPS")
    return _ups_out(ups, _label(session, ups))


@router.patch("/ups/{ups_id}", response_model=UpsOut, tags=["power"])
def update_ups(ups_id: int, body: UpsUpdate, session: SessionDep, _user: UserDep) -> UpsOut:
    ups = get_or_404(session, UpsDevice, ups_id)
    _patch(session, ups, body, ("name", "on_battery", "warn_runtime_s", "notes"), "UPS")
    return _ups_out(ups, _label(session, ups))


@router.delete("/ups/{ups_id}", status_code=204, tags=["power"])
def delete_ups(ups_id: int, session: SessionDep, _user: UserDep) -> Response:
    return _delete(session, UpsDevice, ups_id)


@router.post("/nodes/{node_id}/ups/observations", response_model=OpsIngestResult, tags=["power"])
def ingest_ups(
    node_id: int, body: UpsObservationBatch, session: SessionDep, _user: UserDep
) -> OpsIngestResult:
    source = _ingest_source(session, node_id, body.source)
    return _upsert(
        session, UpsDevice, node_id, source, body.items, lambda i: (i.name,), False, _now()
    )


# --- updates -----------------------------------------------------------------------------


def _update_out(row: PendingUpdate, label: str) -> PendingUpdateOut:
    out = PendingUpdateOut.model_validate(row)
    out.node_label = label
    return out


@router.get("/updates", response_model=list[PendingUpdateOut], tags=["updates"])
def list_updates(
    session: SessionDep,
    canvas_id: CanvasQ = None,
    node_id: NodeQ = None,
    security: Annotated[bool, Query()] = False,
) -> list[PendingUpdateOut]:
    rows = _rows(session, PendingUpdate, canvas_id, node_id)
    return [_update_out(r, label) for r, label in rows if r.security or not security]


@router.get("/updates/summary", response_model=list[UpdateNodeSummary], tags=["updates"])
def update_summary(session: SessionDep, canvas_id: CanvasQ = None) -> list[UpdateNodeSummary]:
    groups: dict[int, tuple[str, list[bool]]] = {}
    for row, label in _rows(session, PendingUpdate, canvas_id, None):
        groups.setdefault(row.node_id, (label, []))[1].append(row.security)
    result = []
    for node_id, (label, flags) in groups.items():
        security, total, state = node_update_state(flags)
        result.append(
            UpdateNodeSummary(
                node_id=node_id,
                node_label=label,
                total=total,
                security_count=security,
                state=state,  # type: ignore[arg-type]
            )
        )
    result.sort(key=lambda s: (s.node_label.lower(), s.node_id))
    return result


@router.post("/updates", response_model=PendingUpdateOut, status_code=201, tags=["updates"])
def create_update(
    body: PendingUpdateCreate, session: SessionDep, _user: UserDep
) -> PendingUpdateOut:
    key = {"package": body.package, "manager": body.manager}
    row = _create(session, PendingUpdate, body, key, "pending update")
    return _update_out(row, _label(session, row))


@router.patch("/updates/{update_id}", response_model=PendingUpdateOut, tags=["updates"])
def update_update(
    update_id: int, body: PendingUpdateUpdate, session: SessionDep, _user: UserDep
) -> PendingUpdateOut:
    row = get_or_404(session, PendingUpdate, update_id)
    required = ("package", "current_version", "new_version", "security", "manager", "notes")
    _patch(session, row, body, required, "pending update")
    return _update_out(row, _label(session, row))


@router.delete("/updates/{update_id}", status_code=204, tags=["updates"])
def delete_update(update_id: int, session: SessionDep, _user: UserDep) -> Response:
    return _delete(session, PendingUpdate, update_id)


@router.post(
    "/nodes/{node_id}/updates/observations", response_model=OpsIngestResult, tags=["updates"]
)
def ingest_updates(
    node_id: int, body: UpdateObservationBatch, session: SessionDep, _user: UserDep
) -> OpsIngestResult:
    source = _ingest_source(session, node_id, body.source)
    return _upsert(
        session,
        PendingUpdate,
        node_id,
        source,
        body.items,
        lambda i: (i.package, i.manager),
        True,
        _now(),
    )
