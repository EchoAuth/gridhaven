"""Map the optional agent report fields onto health items and pending updates."""

import logging
from datetime import datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from gridhaven.health import aware, evaluate_item
from gridhaven.models import Agent, HealthItem, HealthKind, PendingUpdate, SpecSource
from gridhaven.schemas.health import DATA_SCHEMAS
from gridhaven.specs import apply_specs

log = logging.getLogger(__name__)
SOURCE = "agent"


def _health_data(kind: HealthKind, data: dict[str, Any]) -> dict[str, Any]:
    return DATA_SCHEMAS[kind].model_validate(data).model_dump(mode="json", exclude_none=True)


def _sync_health(
    session: Session,
    node_id: int,
    kind: HealthKind,
    wanted: dict[str, dict[str, Any]],
    now: datetime,
) -> None:
    """Upsert agent items of one kind and delete the ones missing from `wanted`."""
    rows = {
        r.name: r
        for r in session.scalars(
            select(HealthItem).where(
                HealthItem.node_id == node_id,
                HealthItem.kind == kind,
                HealthItem.source == SOURCE,
            )
        )
    }
    for name, row in rows.items():
        if name not in wanted:
            session.delete(row)
    for name, data in wanted.items():
        item = rows.get(name)
        if item is None:
            item = HealthItem(node_id=node_id, kind=kind, name=name, source=SOURCE)
            session.add(item)
        item.data = data
        item.observed_at = now
        item.state, item.detail = evaluate_item(item, now)


def _sync_updates(session: Session, node_id: int, upd: dict[str, Any]) -> None:
    manager = upd["manager"]
    checked = aware(datetime.fromisoformat(str(upd["checked_at"])))
    rows = list(
        session.scalars(
            select(PendingUpdate).where(
                PendingUpdate.node_id == node_id, PendingUpdate.source == SOURCE
            )
        )
    )
    if manager == "none":
        for row in rows:
            session.delete(row)
        return
    newest = max((aware(r.observed_at) for r in rows if r.observed_at), default=None)
    if newest is not None and newest == checked:
        return
    keep: dict[tuple[str, str], dict[str, Any]] = {}
    for it in upd.get("items") or []:
        keep[(it["package"], manager)] = it
    existing = {(r.package, r.manager): r for r in rows}
    for key, row in existing.items():
        if key not in keep:
            session.delete(row)
    for key, it in keep.items():
        row = existing.get(key)
        if row is None:
            row = PendingUpdate(node_id=node_id, package=key[0], manager=manager, source=SOURCE)
            session.add(row)
        row.current_version = it.get("current_version") or ""
        row.new_version = it.get("new_version") or ""
        row.security = bool(it.get("security"))
        row.observed_at = checked


def _sync_hardware(session: Session, node_id: int, hw: dict[str, Any]) -> None:
    fields = {k: hw.get(k) for k in ("cpu_model", "cpu_cores", "cpu_threads", "ram_installed_gb")}
    cores, threads = fields["cpu_cores"], fields["cpu_threads"]
    if cores is not None and threads is not None and threads < cores:
        fields["cpu_cores"] = fields["cpu_threads"] = None
    apply_specs(
        session, node_id, fields, hw.get("storage") or [], hw.get("nics") or [], SpecSource.agent
    )


def _run(session: Session, node_id: int, extras: dict[str, Any], now: datetime) -> None:
    if extras.get("containers") is not None:
        wanted = {
            c["name"]: _health_data(
                HealthKind.container,
                {k: c.get(k) for k in ("health", "status", "state", "image")},
            )
            for c in extras["containers"]
        }
        _sync_health(session, node_id, HealthKind.container, wanted, now)
    if extras.get("units") is not None:
        wanted = {
            u["name"]: _health_data(HealthKind.unit, {"active": u["active"], "sub": u["sub"]})
            for u in extras["units"]
        }
        _sync_health(session, node_id, HealthKind.unit, wanted, now)
    if extras.get("certs") is not None:
        wanted = {}
        for c in extras["certs"]:
            try:
                data = _health_data(
                    HealthKind.cert,
                    {k: c.get(k) for k in ("expires_at", "issuer", "subject", "error")},
                )
            except ValueError:
                continue
            wanted[f"{c['host']}:{c['port']}"] = data
        _sync_health(session, node_id, HealthKind.cert, wanted, now)
    if extras.get("updates") is not None:
        _sync_updates(session, node_id, extras["updates"])
    if extras.get("hardware"):
        _sync_hardware(session, node_id, extras["hardware"])


def ingest_extras(
    session: Session, agent: Agent, node_id: int | None, body_extras: dict[str, Any], now: datetime
) -> None:
    """Store the report's containers, units, certs and updates; never raises."""
    if node_id is None or not body_extras:
        return
    try:
        with session.begin_nested():
            _run(session, node_id, body_extras, now)
        session.commit()
    except Exception:
        log.exception("agent %s: could not store report extras", agent.id)
        session.rollback()
