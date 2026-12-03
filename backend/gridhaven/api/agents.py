from datetime import UTC, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from gridhaven import agents as agent_logic
from gridhaven.api.agent_tokens import AgentSummary, summary_of
from gridhaven.api.deps import SessionDep, UserDep, get_or_404
from gridhaven.config import get_settings
from gridhaven.metric_buffer import flush_pending
from gridhaven.models import Agent, AgentMetric, AgentMetricRollup, Node
from gridhaven.schemas.agents import AgentDetail, AgentMetricOut, AgentOverview, AgentPoint

router = APIRouter(prefix="/agents", tags=["agents"])


class AgentRename(BaseModel):
    name: str = Field(min_length=1, max_length=120)


@router.patch("/{agent_id}", response_model=AgentSummary)
def rename_agent(
    agent_id: int, body: AgentRename, _user: UserDep, session: SessionDep
) -> AgentSummary:
    agent = get_or_404(session, Agent, agent_id)
    name = body.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="Name must not be blank")
    if agent_logic.unique_name(session, name, exclude_id=agent.id) != name:
        raise HTTPException(status_code=409, detail="Name already used")
    agent.name = name
    node = session.get(Node, agent.node_id) if agent.node_id is not None else None
    if node is not None:
        node.label = name
    session.commit()
    if node is not None:
        from gridhaven import events_log

        events_log.notify(node.canvas_id)
    return summary_of(agent, datetime.now(UTC))


# ---- read side: overview for Health and the device drawer ----------------------------------

SEVERITY = {"degraded": 0, "warn": 1, "unknown": 2, "ok": 3}
HISTORY_MAX = 288
HISTORY_RANGES = {"1h": timedelta(hours=1), "24h": timedelta(hours=24)}
WEEK_MAX = 336
MONTH_MAX = 720

nodes_router = APIRouter(tags=["agents"])


def _metric_out(row: AgentMetric) -> AgentMetricOut:
    disks = []
    for d in row.disks_json or []:
        item = dict(d)
        pct = agent_logic.disk_pct(item)
        if pct is not None:
            item["used_pct"] = pct
        disks.append(item)
    return AgentMetricOut(
        at=_utc(row.at),  # type: ignore[arg-type]
        cpu_pct=row.cpu_pct,
        load1=row.load1,
        mem_pct=row.mem_pct,
        swap_pct=row.swap_pct,
        uptime_s=row.uptime_s,
        net_rx_bps=row.net_rx_bps,
        net_tx_bps=row.net_tx_bps,
        disks=disks,
        public_ip=row.public_ip or "",
    )


def _utc(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value


def _overview(
    agent: Agent, latest: AgentMetric | None, canvas_id: int | None, now: datetime
) -> dict:
    state, problems = agent_logic.agent_health(agent, latest, now)
    report = agent.last_report_json or {}
    return {
        **summary_of(agent, now).model_dump(),
        "os": str(report.get("os", "") or agent.os or ""),
        "canvas_id": canvas_id,
        "latest": _metric_out(latest) if latest is not None else None,
        "health": state,
        "problems": problems,
        "errors": [str(e) for e in report.get("errors") or []],
    }


def latest_metrics(session: SessionDep, ids: list[int]) -> dict[int, AgentMetric]:
    """The newest raw sample of each agent in `ids`, in one query."""
    latest_at = (
        select(AgentMetric.agent_id, func.max(AgentMetric.at).label("at"))
        .where(AgentMetric.agent_id.in_(ids))
        .group_by(AgentMetric.agent_id)
        .subquery()
    )
    return {
        m.agent_id: m
        for m in session.scalars(
            select(AgentMetric).join(
                latest_at,
                (AgentMetric.agent_id == latest_at.c.agent_id) & (AgentMetric.at == latest_at.c.at),
            )
        )
    }


@router.get("", response_model=list[AgentOverview])
def list_agents(
    session: SessionDep,
    canvas_id: int | None = None,
    problems: bool = False,
) -> list[AgentOverview]:
    flush_pending(session)
    stmt = select(Agent, Node.canvas_id).outerjoin(Node, Node.id == Agent.node_id)
    if canvas_id is not None:
        stmt = stmt.where(Node.canvas_id == canvas_id)
    found = session.execute(stmt).all()
    if not found:
        return []
    ids = [a.id for a, _ in found]
    latest = latest_metrics(session, ids)
    now = datetime.now(UTC)
    rows = [_overview(a, latest.get(a.id), cid, now) for a, cid in found]
    if problems:
        rows = [r for r in rows if r["health"] in ("warn", "degraded")]
    rows.sort(key=lambda r: (SEVERITY[r["health"]], r["name"].lower()))
    return [AgentOverview(**r) for r in rows]


@nodes_router.get("/nodes/{node_id}/agent", response_model=AgentDetail)
def node_agent(
    node_id: int,
    session: SessionDep,
    range: Literal["1h", "24h", "7d", "30d"] = "24h",  # noqa: A002
) -> AgentDetail:
    flush_pending(session)
    agent = session.scalar(select(Agent).where(Agent.node_id == node_id))
    node = session.get(Node, node_id)
    if agent is None or node is None:
        raise HTTPException(status_code=404, detail="Not an agent node")
    now = datetime.now(UTC)
    latest = session.scalar(
        select(AgentMetric)
        .where(AgentMetric.agent_id == agent.id)
        .order_by(AgentMetric.at.desc(), AgentMetric.id.desc())
        .limit(1)
    )
    history = _history(session, agent.id, range, now)
    return AgentDetail(**_overview(agent, latest, node.canvas_id, now), history=history)


def _stride(points: list[AgentPoint], limit: int) -> list[AgentPoint]:
    if len(points) > limit:
        stride = -(-len(points) // limit)
        points = points[::-stride][::-1]
    return points


def _rollup_points(
    session: SessionDep, agent_id: int, size: int, start: datetime, end: datetime | None
) -> list[AgentPoint]:
    stmt = select(AgentMetricRollup).where(
        AgentMetricRollup.agent_id == agent_id,
        AgentMetricRollup.bucket_s == size,
        AgentMetricRollup.at >= start,
    )
    if end is not None:
        stmt = stmt.where(AgentMetricRollup.at < end)
    return [
        AgentPoint(
            at=_utc(r.at),
            cpu_pct=r.cpu_avg,
            mem_pct=r.mem_avg,
            cpu_max=r.cpu_max,
            mem_max=r.mem_max,
        )
        for r in session.scalars(stmt.order_by(AgentMetricRollup.at))
    ]


def _history(session: SessionDep, agent_id: int, window: str, now: datetime) -> list[AgentPoint]:
    settings = get_settings()
    if window in HISTORY_RANGES:
        start = now - HISTORY_RANGES[window]
        rows = session.execute(
            select(AgentMetric.at, AgentMetric.cpu_pct, AgentMetric.mem_pct)
            .where(AgentMetric.agent_id == agent_id, AgentMetric.at >= start)
            .order_by(AgentMetric.at, AgentMetric.id)
        ).all()
        points: dict[datetime, AgentPoint] = {}
        for at, cpu, mem in rows:
            points[_utc(at)] = AgentPoint(at=_utc(at), cpu_pct=cpu, mem_pct=mem)
        first_raw = min(points) if points else None
        if first_raw is None or first_raw - start > timedelta(minutes=10):
            # raw rows are gone for the start of the window: fill it from 5 min rollups
            for p in _rollup_points(session, agent_id, 300, start, first_raw):
                if first_raw is None or p.at + timedelta(seconds=300) <= first_raw:
                    points.setdefault(p.at, p)
        return _stride([points[k] for k in sorted(points)], HISTORY_MAX)
    if window == "7d":
        start = now - timedelta(days=7)
        fine = now - timedelta(days=settings.agent_metrics_5m_days)
        merged: dict[datetime, AgentPoint] = {}
        if fine > start:
            for p in _rollup_points(session, agent_id, 3600, start, fine):
                merged[p.at] = p
        for p in _rollup_points(session, agent_id, 300, max(start, fine), None):
            merged[p.at] = p
        return _stride([merged[k] for k in sorted(merged)], WEEK_MAX)
    points_30 = _rollup_points(session, agent_id, 3600, now - timedelta(days=30), None)
    return _stride(points_30, MONTH_MAX)
