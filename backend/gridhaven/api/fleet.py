import math
from datetime import UTC, datetime, timedelta
from typing import Literal

from fastapi import APIRouter
from sqlalchemy import case, func, select

from gridhaven import agents as agent_logic
from gridhaven.api.agents import SEVERITY, _overview, latest_metrics
from gridhaven.api.deps import SessionDep
from gridhaven.metric_buffer import flush_pending
from gridhaven.models import (
    Agent,
    AgentMetric,
    AgentMetricRollup,
    AgentToken,
    HealthItem,
    HealthKind,
    Node,
    PendingUpdate,
    Zone,
)
from gridhaven.schemas.fleet import FleetCounters, FleetOut, FleetRow, FleetSpark

router = APIRouter(prefix="/fleet", tags=["agents"])

FleetStatus = Literal["online", "offline", "ok", "warn", "degraded", "unknown"]
BUCKETS = 24
ROLLUP_S = 300


def _aware(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value


def _cert_days(items: list[HealthItem], now: datetime) -> int | None:
    best: int | None = None
    for item in items:
        raw = (item.data or {}).get("expires_at")
        if not raw:
            continue
        try:
            expires = _aware(datetime.fromisoformat(str(raw).replace("Z", "+00:00")))
        except ValueError:
            continue
        # a minute of grace so "10 days from a moment ago" still reads 10
        days = math.floor((expires - now + timedelta(minutes=1)).total_seconds() / 86400)
        best = days if best is None else min(best, days)
    return best


def _sparks(
    session: SessionDep, ids: list[int], now: datetime
) -> dict[int, dict[str, list[float | None]]]:
    """Hourly averages of the last 24 h for every agent: one raw query, one rollup query."""
    edges = [now - timedelta(hours=BUCKETS - i) for i in range(BUCKETS + 1)]

    def columns(table: type, cpu, mem):  # type: ignore[no-untyped-def]
        cols = []
        for i in range(BUCKETS):
            inside = (table.at >= edges[i]) & (table.at < edges[i + 1])
            cols.append(func.avg(case((inside, cpu), else_=None)))
            cols.append(func.avg(case((inside, mem), else_=None)))
        return cols

    out: dict[int, dict[str, list[float | None]]] = {
        i: {"cpu": [None] * BUCKETS, "mem": [None] * BUCKETS} for i in ids
    }
    raw = session.execute(
        select(
            AgentMetric.agent_id, *columns(AgentMetric, AgentMetric.cpu_pct, AgentMetric.mem_pct)
        )
        .where(AgentMetric.agent_id.in_(ids), AgentMetric.at >= edges[0])
        .group_by(AgentMetric.agent_id)
    ).all()
    for agent_id, *vals in raw:
        for b in range(BUCKETS):
            out[agent_id]["cpu"][b] = vals[2 * b]
            out[agent_id]["mem"][b] = vals[2 * b + 1]
    rolled = session.execute(
        select(
            AgentMetricRollup.agent_id,
            *columns(AgentMetricRollup, AgentMetricRollup.cpu_avg, AgentMetricRollup.mem_avg),
        )
        .where(
            AgentMetricRollup.agent_id.in_(ids),
            AgentMetricRollup.bucket_s == ROLLUP_S,
            AgentMetricRollup.at >= edges[0],
        )
        .group_by(AgentMetricRollup.agent_id)
    ).all()
    for agent_id, *vals in rolled:
        for b in range(BUCKETS):
            if out[agent_id]["cpu"][b] is None:
                out[agent_id]["cpu"][b] = vals[2 * b]
            if out[agent_id]["mem"][b] is None:
                out[agent_id]["mem"][b] = vals[2 * b + 1]
    return out


@router.get("", response_model=FleetOut)
def fleet(
    session: SessionDep,
    zone_id: int | None = None,
    tag: str | None = None,
    status: FleetStatus | None = None,
    problems: bool = False,
) -> FleetOut:
    flush_pending(session)
    stmt = (
        select(Agent, Node.canvas_id, AgentToken.tags, Node.zone_id, Zone.name)
        .outerjoin(Node, Node.id == Agent.node_id)
        .outerjoin(AgentToken, AgentToken.id == Agent.token_id)
        .outerjoin(Zone, Zone.id == Node.zone_id)
    )
    if zone_id is not None:
        stmt = stmt.where(Node.zone_id == zone_id)
    found = [r for r in session.execute(stmt).all() if tag is None or tag in (r[2] or [])]
    if not found:
        return FleetOut(counters=FleetCounters(), rows=[])
    ids = [r[0].id for r in found]
    node_ids = [r[0].node_id for r in found if r[0].node_id is not None]
    latest = latest_metrics(session, ids)
    now = datetime.now(UTC)

    items: dict[int, list[HealthItem]] = {}
    updates: dict[int, tuple[int, int]] = {}
    if node_ids:
        for item in session.scalars(
            select(HealthItem).where(
                HealthItem.node_id.in_(node_ids),
                HealthItem.source == "agent",
                HealthItem.kind.in_([HealthKind.container, HealthKind.cert]),
            )
        ):
            items.setdefault(item.node_id, []).append(item)
        for nid, total, sec in session.execute(
            select(
                PendingUpdate.node_id,
                func.count(PendingUpdate.id),
                func.sum(case((PendingUpdate.security.is_(True), 1), else_=0)),
            )
            .where(PendingUpdate.node_id.in_(node_ids))
            .group_by(PendingUpdate.node_id)
        ):
            updates[nid] = (int(total), int(sec or 0))
    sparks = _sparks(session, ids, now)

    rows: list[FleetRow] = []
    for agent, canvas_id, tags, zid, zname in found:
        base = _overview(agent, latest.get(agent.id), canvas_id, now)
        m = latest.get(agent.id)
        mine = items.get(agent.node_id, []) if agent.node_id is not None else []
        containers = [i for i in mine if i.kind == HealthKind.container]
        certs = [i for i in mine if i.kind == HealthKind.cert]
        pcts = (
            [p for d in (m.disks_json or []) if (p := agent_logic.disk_pct(d)) is not None]
            if m
            else []
        )
        pending, security = updates.get(agent.node_id, (0, 0))
        rows.append(
            FleetRow(
                **base,
                tags=list(tags or []),
                zone_id=zid,
                zone_name=zname,
                load1=m.load1 if m else None,
                cpu_pct=m.cpu_pct if m else None,
                mem_pct=m.mem_pct if m else None,
                disk_pct=max(pcts) if pcts else None,
                uptime_s=m.uptime_s if m else None,
                containers_up=(
                    sum(1 for c in containers if (c.data or {}).get("state") == "running")
                    if containers
                    else None
                ),
                containers_total=len(containers) if containers else None,
                updates_pending=pending,
                updates_security=security,
                cert_days_min=_cert_days(certs, now),
                spark=FleetSpark(**sparks[agent.id]),
            )
        )
    if problems:
        rows = [r for r in rows if r.health in ("warn", "degraded")]
    if status in ("online", "offline"):
        rows = [r for r in rows if r.online == (status == "online")]
    elif status is not None:
        rows = [r for r in rows if r.health == status]
    rows.sort(key=lambda r: (SEVERITY[r.health], r.name.lower()))
    counters = FleetCounters(
        total=len(rows),
        online=sum(1 for r in rows if r.online),
        offline=sum(1 for r in rows if not r.online),
        problems=sum(1 for r in rows if r.health in ("warn", "degraded")),
        need_updates=sum(1 for r in rows if r.updates_pending > 0),
        outdated=sum(1 for r in rows if r.outdated),
    )
    return FleetOut(counters=counters, rows=rows)
