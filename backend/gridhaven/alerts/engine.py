"""Alert state machine: pure database logic, no network.

`on_result` runs after every recorded check result. Alerts are opt-in per check: a check
with `alert_enabled` false only keeps its consecutive-failure counter.
"""

import logging
from datetime import UTC, datetime, time, timedelta, tzinfo
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import select
from sqlalchemy.orm import Session

from gridhaven.alerts.rules import matching_rules
from gridhaven.config import Settings, get_settings
from gridhaven.models import (
    Alert,
    AlertMessage,
    AlertMessageKind,
    AlertMessageStatus,
    AlertState,
    AlertTarget,
    Check,
    CheckState,
    Node,
)

log = logging.getLogger(__name__)

MAX_DEPTH = 8


def aware(value: datetime) -> datetime:
    # SQLite hands back naive datetimes; everything we store is UTC.
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value


def _zone(name: str) -> tzinfo:
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError):
        log.warning("unknown timezone %r, using UTC", name)
        return UTC


def _parse(value: str) -> time:
    hour, minute = value.split(":")
    return time(int(hour), int(minute))


def quiet_end(check: Check, now: datetime, tz_name: str) -> datetime | None:
    """The end of the check's quiet window when `now` lies inside it, else None."""
    if not check.alert_quiet_start or not check.alert_quiet_end:
        return None
    tz = _zone(tz_name)
    local = now.astimezone(tz)
    start, end = _parse(check.alert_quiet_start), _parse(check.alert_quiet_end)
    t = local.timetz().replace(tzinfo=None)
    if start == end:
        return None
    if start < end:
        inside, day = start <= t < end, local.date()
    elif t >= start:
        inside, day = True, local.date() + timedelta(days=1)
    else:
        inside, day = t < end, local.date()
    if not inside:
        return None
    return datetime.combine(day, end, tzinfo=tz).astimezone(UTC)


def _targets(session: Session, check: Check) -> list[AlertTarget]:
    stmt = select(AlertTarget).where(AlertTarget.enabled.is_(True)).order_by(AlertTarget.id)
    if check.alert_target_ids is not None:
        stmt = stmt.where(AlertTarget.id.in_(check.alert_target_ids))
    else:
        rules = matching_rules(session, check)
        if rules and all(r.target_ids is not None for r in rules):
            wanted = {i for r in rules for i in r.target_ids or []}
            stmt = stmt.where(AlertTarget.id.in_(wanted))
    return list(session.scalars(stmt))


def _queue(
    session: Session,
    check: Check,
    alert: Alert,
    kind: AlertMessageKind,
    now: datetime,
    delay_s: int,
    settings: Settings,
) -> None:
    due = now + timedelta(seconds=delay_s)
    held = quiet_end(check, now, settings.timezone)
    if held is not None and held > due:
        due = held
    for target in _targets(session, check):
        session.add(
            AlertMessage(
                alert_id=alert.id,
                target_id=target.id,
                kind=kind,
                status=AlertMessageStatus.pending,
                next_attempt_at=due,
                created_at=now,
            )
        )


def _ancestor_root(session: Session, node: Node) -> int | None:
    """Root alert id of the nearest ancestor node with an open alert, or None."""
    seen = {node.id}
    parent_id = node.parent_id
    for _ in range(MAX_DEPTH):
        if parent_id is None or parent_id in seen:
            return None
        seen.add(parent_id)
        found = session.scalars(
            select(Alert)
            .where(Alert.node_id == parent_id, Alert.state == AlertState.open)
            .order_by(Alert.id)
        ).first()
        if found is not None:
            return found.root_alert_id or found.id
        parent = session.get(Node, parent_id)
        parent_id = parent.parent_id if parent is not None else None
    return None


def _descendants(session: Session, node_id: int) -> set[int]:
    seen = {node_id}
    frontier = {node_id}
    out: set[int] = set()
    for _ in range(MAX_DEPTH):
        children = set(session.scalars(select(Node.id).where(Node.parent_id.in_(frontier))))
        frontier = children - seen
        if not frontier:
            break
        seen |= frontier
        out |= frontier
    return out


def _adopt(session: Session, root: Alert) -> None:
    """Fold open alerts on descendant nodes under a newly opened root."""
    nodes = _descendants(session, root.node_id)
    if not nodes:
        return
    children = list(
        session.scalars(
            select(Alert).where(
                Alert.node_id.in_(nodes),
                Alert.state == AlertState.open,
                Alert.id != root.id,
                Alert.root_alert_id.is_(None),
            )
        )
    )
    if not children:
        return
    ids = [c.id for c in children]
    for alert in session.scalars(select(Alert).where(Alert.root_alert_id.in_(ids))):
        alert.root_alert_id = root.id
    for child in children:
        child.root_alert_id = root.id
    for msg in session.scalars(
        select(AlertMessage).where(
            AlertMessage.alert_id.in_(ids),
            AlertMessage.status == AlertMessageStatus.pending,
            AlertMessage.kind == AlertMessageKind.down,
        )
    ):
        msg.status = AlertMessageStatus.cancelled


def _open(session: Session, check: Check, now: datetime, settings: Settings) -> None:
    alert = session.scalars(
        select(Alert)
        .where(Alert.check_id == check.id, Alert.state == AlertState.resolved)
        .order_by(Alert.resolved_at.desc(), Alert.id.desc())
    ).first()
    reopened = (
        alert is not None
        and alert.resolved_at is not None
        and (now - aware(alert.resolved_at)).total_seconds() < check.alert_cooldown_s
    )
    if reopened and alert is not None:
        alert.state = AlertState.open
        alert.resolved_at = None
        alert.alert_count += 1
        alert.root_alert_id = None
    else:
        alert = Alert(check_id=check.id, node_id=check.node_id, opened_at=now)
        session.add(alert)
    session.flush()
    root = _ancestor_root(session, check.node)
    if root is not None:
        alert.root_alert_id = root
        return
    if not reopened:
        _queue(
            session, check, alert, AlertMessageKind.down, now, settings.alert_fold_grace_s, settings
        )
    _adopt(session, alert)


def _resolve(
    session: Session, check: Check, alert: Alert, now: datetime, settings: Settings
) -> None:
    alert.state = AlertState.resolved
    alert.resolved_at = now
    if alert.root_alert_id is not None or not check.alert_recovery:
        return
    down_sent = session.scalars(
        select(AlertMessage.id).where(
            AlertMessage.alert_id == alert.id,
            AlertMessage.kind == AlertMessageKind.down,
            AlertMessage.status != AlertMessageStatus.cancelled,
        )
    ).first()
    if down_sent is not None:
        _queue(session, check, alert, AlertMessageKind.recovery, now, 0, settings)


def on_result(
    session: Session,
    check: Check,
    state: CheckState,
    now: datetime,
    settings: Settings | None = None,
) -> None:
    settings = settings or get_settings()
    if state == CheckState.down:
        check.fail_count += 1
    elif state == CheckState.up:
        check.fail_count = 0
    if check.alert_enabled or matching_rules(session, check):
        open_alert = session.scalars(
            select(Alert).where(Alert.check_id == check.id, Alert.state == AlertState.open)
        ).first()
        if state == CheckState.down:
            if open_alert is None and check.fail_count >= check.alert_threshold:
                _open(session, check, now, settings)
        elif state == CheckState.up and open_alert is not None:
            _resolve(session, check, open_alert, now, settings)
    session.commit()
