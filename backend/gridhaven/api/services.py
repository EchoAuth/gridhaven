from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Query
from sqlalchemy import case, func, select

from gridhaven.api.deps import SessionDep
from gridhaven.db import utcnow
from gridhaven.models import Canvas, Check, CheckKind, CheckResult, CheckState, Node, Zone
from gridhaven.schemas import HistoryBucket, ServiceRow, ServiceUptime, UptimeWindow

router = APIRouter(tags=["services"])

WINDOWS = {"h24": timedelta(hours=24), "d7": timedelta(days=7), "d30": timedelta(days=30)}
BUCKETS = 24


def _now() -> datetime:
    return utcnow()


def _aware(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value


def _uptime(session: SessionDep, ids: list[int], now: datetime) -> dict[int, ServiceUptime]:
    empty = UptimeWindow(pct=None, samples=0, coverage_s=0)
    per_window: dict[str, dict[int, UptimeWindow]] = {}
    for name, span in WINDOWS.items():
        since = now - span
        rows = session.execute(
            select(
                CheckResult.check_id,
                func.sum(case((CheckResult.state == CheckState.up, 1), else_=0)),
                func.sum(case((CheckResult.state == CheckState.down, 1), else_=0)),
                func.min(CheckResult.at),
            )
            .where(CheckResult.check_id.in_(ids), CheckResult.at >= since)
            .group_by(CheckResult.check_id)
        ).all()
        out: dict[int, UptimeWindow] = {}
        for check_id, up, down, oldest in rows:
            up, down = int(up or 0), int(down or 0)
            total = up + down
            covered = max(0, int((now - _aware(oldest)).total_seconds()))
            out[check_id] = UptimeWindow(
                pct=round(up * 100 / total, 3) if total else None,
                samples=total,
                coverage_s=min(covered, int(span.total_seconds())),
            )
        per_window[name] = out
    return {i: ServiceUptime(**{n: per_window[n].get(i, empty) for n in WINDOWS}) for i in ids}


def _history(session: SessionDep, ids: list[int], now: datetime) -> dict[int, list[HistoryBucket]]:
    current = now.replace(minute=0, second=0, microsecond=0)
    first = current - timedelta(hours=BUCKETS - 1)
    starts = [first + timedelta(hours=i) for i in range(BUCKETS)]
    seen: dict[int, list[set[CheckState]]] = {i: [set() for _ in starts] for i in ids}
    rows = session.execute(
        select(CheckResult.check_id, CheckResult.at, CheckResult.state).where(
            CheckResult.check_id.in_(ids), CheckResult.at >= first
        )
    ).all()
    for check_id, at, state in rows:
        idx = int((_aware(at) - first).total_seconds() // 3600)
        if 0 <= idx < BUCKETS:
            seen[check_id][idx].add(state)
    out: dict[int, list[HistoryBucket]] = {}
    for check_id, buckets in seen.items():
        out[check_id] = [
            HistoryBucket(
                start=start,
                state="down"
                if CheckState.down in states
                else "up"
                if CheckState.up in states
                else "none",
            )
            for start, states in zip(starts, buckets, strict=True)
        ]
    return out


@router.get("/services", response_model=list[ServiceRow])
def list_services(
    session: SessionDep,
    canvas_id: int | None = None,
    state: CheckState | None = None,
    kind: CheckKind | None = None,
    q: Annotated[str | None, Query(max_length=200)] = None,
) -> list[ServiceRow]:
    now = _now()
    stmt = (
        select(Check, Node, Canvas, Zone.name)
        .join(Node, Node.id == Check.node_id)
        .join(Canvas, Canvas.id == Node.canvas_id)
        .outerjoin(Zone, Zone.id == Node.zone_id)
    )
    if canvas_id is not None:
        stmt = stmt.where(Node.canvas_id == canvas_id)
    if state is not None:
        stmt = stmt.where(Check.last_state == state)
    if kind is not None:
        stmt = stmt.where(Check.kind == kind)
    if q and q.strip():
        like = f"%{q.strip().lower()}%"
        stmt = stmt.where(
            func.lower(Node.label).like(like)
            | func.lower(Node.ip).like(like)
            | func.lower(Check.target).like(like)
        )
    stmt = stmt.order_by(
        case((Check.last_state == CheckState.down, 0), else_=1), func.lower(Node.label), Check.id
    )
    found = session.execute(stmt).all()
    if not found:
        return []
    ids = [c.id for c, _, _, _ in found]
    uptime = _uptime(session, ids, now)
    history = _history(session, ids, now)

    # Latest result per check: one grouped query for the timestamp, one to read the rows.
    latest_at = (
        select(CheckResult.check_id, func.max(CheckResult.at).label("at"))
        .where(CheckResult.check_id.in_(ids))
        .group_by(CheckResult.check_id)
        .subquery()
    )
    latest = {
        r.check_id: r
        for r in session.scalars(
            select(CheckResult).join(
                latest_at,
                (CheckResult.check_id == latest_at.c.check_id) & (CheckResult.at == latest_at.c.at),
            )
        )
    }
    rows = []
    for check, node, canvas, zone_name in found:
        last = latest.get(check.id)
        rows.append(
            ServiceRow(
                check_id=check.id,
                node_id=node.id,
                node_name=node.label,
                node_ip=node.ip or None,
                node_type=node.type,
                canvas_id=canvas.id,
                canvas_name=canvas.name,
                zone_id=node.zone_id,
                zone_name=zone_name,
                kind=check.kind,
                target=check.target,
                port=check.port,
                agent=(node.meta_json or {}).get("agent") is True,
                enabled=check.enabled,
                alert_enabled=check.alert_enabled,
                interval_s=check.interval_s,
                state=check.last_state,
                last_change_at=check.last_change_at,
                last_at=last.at if last else None,
                last_latency_ms=last.latency_ms if last else None,
                last_detail=(last.detail if last else "") or "",
                uptime=uptime[check.id],
                history=history[check.id],
            )
        )
    return rows
