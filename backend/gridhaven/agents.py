"""Remote node agents: node and heartbeat check upkeep, report storage, offline sweep.

The heartbeat is an ordinary check of kind `agent`; its state goes through the scheduler's
`_record`, so node events, SSE and per-service alerts need no agent-specific code.
"""

from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from gridhaven import events_log
from gridhaven.checks.probes import ProbeResult
from gridhaven.metric_buffer import flush_pending, get_buffer
from gridhaven.models import (
    Agent,
    AgentMetric,
    AgentToken,
    Canvas,
    Check,
    CheckKind,
    CheckState,
    Node,
    NodeType,
    Zone,
)

EXTERNAL_ZONE = "External"
MISSED_INTERVALS = 3
EXTRA_KEYS = ("containers", "units", "updates", "certs", "checks", "hardware")


def _aware(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value


def is_online(agent: Agent, now: datetime) -> bool:
    if agent.last_seen_at is None:
        return False
    return (now - _aware(agent.last_seen_at)).total_seconds() <= MISSED_INTERVALS * agent.interval_s


def unique_name(session: Session, name: str, exclude_id: int | None = None) -> str:
    """`name`, or `name-2`, `name-3`... when another agent already uses it."""
    stmt = select(Agent.name)
    if exclude_id is not None:
        stmt = stmt.where(Agent.id != exclude_id)
    taken = set(session.scalars(stmt))
    if name not in taken:
        return name
    n = 2
    while f"{name}-{n}"[:120] in taken:
        n += 1
    return f"{name}-{n}"[:120]


def ensure_node(session: Session, agent: Agent) -> Node:
    """Create or repair the agent's node, External zone and heartbeat check. Commits."""
    token = session.get(AgentToken, agent.token_id)
    canvas = session.get(Canvas, token.canvas_id) if token and token.canvas_id else None
    node = session.get(Node, agent.node_id) if agent.node_id is not None else None
    if node is None:
        if canvas is None:
            canvas = session.scalar(select(Canvas).order_by(Canvas.id).limit(1))
        if canvas is None:
            raise ValueError("no canvas to place the agent on")
        zone = session.scalar(
            select(Zone).where(Zone.canvas_id == canvas.id, Zone.name == EXTERNAL_ZONE)
        )
        if zone is None:
            zone = Zone(canvas_id=canvas.id, name=EXTERNAL_ZONE)
            session.add(zone)
            session.flush()
        node = Node(
            canvas_id=canvas.id,
            zone_id=zone.id,
            type=NodeType.server,
            label=agent.name,
            hostname=agent.hostname,
            meta_json={
                "agent": True,
                "agent_uid": agent.agent_uid,
                "tags": list(token.tags) if token else [],
            },
        )
        session.add(node)
        session.flush()
        events_log.record(session, node, "created")
        agent.node_id = node.id
    check = session.get(Check, agent.check_id) if agent.check_id is not None else None
    if check is None:
        check = Check(
            node_id=node.id,
            kind=CheckKind.agent,
            target=f"agent:{agent.agent_uid}",
            interval_s=agent.interval_s,
        )
        session.add(check)
        session.flush()
        agent.check_id = check.id
    elif check.interval_s != agent.interval_s:
        check.interval_s = agent.interval_s
    session.commit()
    events_log.notify(node.canvas_id)
    return node


def _metric_row(
    agent_id: int, at: datetime, data: dict[str, Any], public_ip: str
) -> dict[str, Any]:
    return {
        "agent_id": agent_id,
        "at": at,
        "cpu_pct": data.get("cpu_pct"),
        "load1": data.get("load1"),
        "mem_pct": data.get("mem_pct"),
        "swap_pct": data.get("swap_pct"),
        "uptime_s": data.get("uptime_s"),
        "net_rx_bps": data.get("net_rx_bps"),
        "net_tx_bps": data.get("net_tx_bps"),
        "disks_json": data.get("disks") or [],
        "public_ip": public_ip,
    }


def _store_metric(session: Session, row: dict[str, Any]) -> None:
    """Buffer the row for a bulk insert, or add it to the session when write-through."""
    from gridhaven.config import get_settings

    if get_settings().agent_metric_flush_ms <= 0:
        session.add(AgentMetric(**row))
    elif get_buffer().add(row):
        flush_pending(session)


def _store_backlog(
    session: Session, agent: Agent, backlog: list[dict[str, Any]], now: datetime, days: int
) -> None:
    """Store buffered samples at their own time, clamped to the retention window.

    Samples whose time already exists for this agent are skipped, so a replay after a lost
    response does not double up. Heartbeat and last_seen are not touched.
    """
    oldest = now - timedelta(days=days)
    seen = {
        _aware(at)
        for at in session.scalars(
            select(AgentMetric.at).where(AgentMetric.agent_id == agent.id, AgentMetric.at >= oldest)
        )
    }
    seen |= get_buffer().pending_times(agent.id)
    for item in backlog:
        at = _aware(datetime.fromisoformat(str(item["sent_at"])))
        at = min(max(at, oldest), now)
        if at in seen:
            continue
        seen.add(at)
        _store_metric(session, _metric_row(agent.id, at, item, ""))


def record_report(session: Session, agent: Agent, data: dict[str, Any], now: datetime) -> None:
    """Store one metric sample, mark the agent seen and record the heartbeat as up."""
    from gridhaven.checks.scheduler import _record
    from gridhaven.config import get_settings

    data = dict(data)
    backlog = data.pop("backlog", None) or []
    popped = {k: data.pop(k, None) for k in EXTRA_KEYS}
    remote_checks = popped.pop("checks")
    extras = {k: v for k, v in popped.items() if v is not None}
    if agent.node_id is None or agent.check_id is None:
        ensure_node(session, agent)
    if backlog:
        _store_backlog(session, agent, backlog, now, get_settings().agent_metrics_days)
    _store_metric(session, _metric_row(agent.id, now, data, data.get("public_ip") or ""))
    agent.last_seen_at = now
    agent.last_report_json = data
    if data.get("version"):
        agent.version = str(data["version"])[:32]
    check = session.get(Check, agent.check_id)
    if check is None:  # unreachable after ensure_node, kept for the type checker
        session.commit()
        return
    _record(session, check, ProbeResult(CheckState.up), now)
    if extras:
        from gridhaven.agents_extras import ingest_extras

        ingest_extras(session, agent, agent.node_id, extras, now)
    if remote_checks is not None:
        from gridhaven.agents_checks import sync_remote_checks

        sync_remote_checks(session, agent, agent.node_id, remote_checks, now)


def _mark_remote_unknown(session: Session, node_id: int, now: datetime) -> None:
    """An offline agent cannot vouch for its remote checks: record them as unknown once."""
    from gridhaven.checks.scheduler import _record

    rows = list(
        session.scalars(
            select(Check).where(
                Check.node_id == node_id,
                Check.source == "agent",
                Check.enabled.is_(True),
                Check.last_state != CheckState.unknown,
            )
        )
    )
    for row in rows:
        _record(session, row, ProbeResult(CheckState.unknown, None, "agent offline"), now)


def sweep_offline(session: Session, now: datetime) -> int:
    """Record `down` for agents silent for more than 3 intervals. Returns how many flipped."""
    from gridhaven.checks.scheduler import _record

    rows = session.execute(
        select(Agent, Check)
        .join(Check, Check.id == Agent.check_id)
        .where(Agent.last_seen_at.is_not(None), Check.enabled.is_(True))
        .order_by(Agent.id)
    ).all()
    flipped = 0
    for agent, check in rows:
        silent = (now - _aware(agent.last_seen_at)).total_seconds()  # type: ignore[arg-type]
        if silent <= MISSED_INTERVALS * agent.interval_s or check.last_state == CheckState.down:
            continue
        _record(
            session,
            check,
            ProbeResult(CheckState.down, None, f"no report for {int(silent)} s"),
            now,
        )
        flipped += 1
        if agent.node_id is not None:
            _mark_remote_unknown(session, agent.node_id, now)
    return flipped


def purge_metrics(
    session: Session, now: datetime, raw_hours: int, five_min_days: int, days: int
) -> None:
    from gridhaven.agent_rollups import purge

    purge(session, now, raw_hours, five_min_days, days)


def disk_pct(disk: dict[str, Any]) -> float | None:
    pct = disk.get("used_pct")
    if pct is not None:
        return float(pct)
    total, used = disk.get("total_bytes"), disk.get("used_bytes")
    if total and used is not None:
        return round(used * 100 / total, 1)
    return None


def agent_health(agent: Agent, latest: AgentMetric | None, now: datetime) -> tuple[str, list[str]]:
    """Health state and problem strings for one agent."""
    if agent.last_seen_at is None:
        return "unknown", []
    if not is_online(agent, now):
        return "degraded", ["offline"]
    problems: list[str] = []
    if latest is not None:
        for disk in latest.disks_json or []:
            pct = disk_pct(disk)
            if pct is not None and pct >= 90:
                problems.append(f"disk {disk.get('mount', '?')} {round(pct)}%")
        if latest.mem_pct is not None and latest.mem_pct >= 95:
            problems.append(f"memory {round(latest.mem_pct)}%")
    return ("warn" if problems else "ok"), problems
