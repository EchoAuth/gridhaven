"""Pure state rules for health items."""

from datetime import UTC, datetime, timedelta
from typing import Any

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from gridhaven.models.health import HealthItem, HealthKind, HealthState
from gridhaven.schemas.health import DATA_SCHEMAS

STALE_AFTER = timedelta(hours=24)
SCRUB_MAX_AGE = timedelta(days=35)

OK, WARN, DEGRADED, UNKNOWN = (
    HealthState.ok,
    HealthState.warn,
    HealthState.degraded,
    HealthState.unknown,
)
# Worst first; unknown sits between warn and ok so a silent device is never "fine".
SEVERITY = {DEGRADED: 0, WARN: 1, UNKNOWN: 2, OK: 3}

Result = tuple[HealthState, str]


def aware(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value


def _num(value: float) -> str:
    return f"{value:g}"


def _plural(n: int, word: str) -> str:
    return f"{n} {word}" if n == 1 else f"{n} {word}s"


def _cert(d: Any, warn: float | None, crit: float | None, now: datetime) -> Result:
    if d.expires_at is None:
        return DEGRADED, f"check failed: {d.error}"
    warn_days = 30 if warn is None else warn
    crit_days = 7 if crit is None else crit
    delta = aware(d.expires_at) - now
    days = delta.total_seconds() / 86400
    whole = int(days // 1)
    if delta.total_seconds() < 0:
        ago = int(-days // 1)
        return DEGRADED, "expired today" if ago == 0 else f"expired {_plural(ago, 'day')} ago"
    detail = "expires today" if whole == 0 else f"expires in {_plural(whole, 'day')}"
    if days < crit_days:
        return DEGRADED, detail
    if days < warn_days:
        return WARN, detail
    return OK, detail


def _pool(d: Any, warn: float | None, crit: float | None, now: datetime) -> Result:
    warn_pct = 80 if warn is None else warn
    crit_pct = 90 if crit is None else crit
    if d.status != "online":
        return DEGRADED, f"pool {d.status}"
    if d.used_pct >= crit_pct:
        return DEGRADED, f"pool {_num(d.used_pct)}% used"
    if d.used_pct >= warn_pct:
        return WARN, f"pool {_num(d.used_pct)}% used"
    if d.last_scrub_at is not None and now - aware(d.last_scrub_at) > SCRUB_MAX_AGE:
        return WARN, f"last scrub {(now - aware(d.last_scrub_at)).days} days ago"
    return OK, f"pool {_num(d.used_pct)}% used"


def _psu(d: Any, warn: float | None, crit: float | None, now: datetime) -> Result:
    if d.status == "failed":
        return DEGRADED, "PSU failed"
    if d.status == "absent":
        return WARN, "PSU absent"
    return OK, "PSU ok" if d.watts is None else f"PSU ok, {_num(d.watts)} W"


def _sensor(d: Any, warn: float | None, crit: float | None, now: datetime) -> Result:
    if d.type == "fan":
        if d.value == 0:
            return DEGRADED, "fan stopped"
        return OK, f"{_num(d.value)} {d.unit}"
    warn_t = 70 if warn is None else warn
    crit_t = 85 if crit is None else crit
    text = f"{_num(d.value)} {d.unit}"
    if d.value >= crit_t:
        return DEGRADED, text
    if d.value >= warn_t:
        return WARN, text
    return OK, text


def _disk(d: Any, warn: float | None, crit: float | None, now: datetime) -> Result:
    warn_w = 90 if warn is None else warn
    crit_w = 98 if crit is None else crit
    if d.smart == "failed":
        return DEGRADED, "SMART failed"
    if d.wear_pct is not None and d.wear_pct >= crit_w:
        return DEGRADED, f"{_num(d.wear_pct)}% worn"
    if d.wear_pct is not None and d.wear_pct >= warn_w:
        return WARN, f"{_num(d.wear_pct)}% worn"
    if d.reallocated:
        return WARN, f"{d.reallocated} reallocated sectors"
    return OK, "SMART unknown" if d.smart == "unknown" else "SMART passed"


def _unit(d: Any, warn: float | None, crit: float | None, now: datetime) -> Result:
    if d.active == "failed":
        return DEGRADED, "failed"
    if d.active == "active":
        return OK, f"active ({d.sub})"
    return WARN, f"{d.active} ({d.sub})"


def _container(d: Any, warn: float | None, crit: float | None, now: datetime) -> Result:
    if d.state == "dead":
        return DEGRADED, "dead"
    if d.state and d.state != "running":
        return WARN, d.state
    if d.health == "unhealthy":
        return DEGRADED, "unhealthy"
    if d.health == "starting":
        return WARN, "starting"
    if d.health == "none":
        return OK, d.status or "running, no healthcheck"
    return OK, "healthy"


_RULES = {
    HealthKind.cert: _cert,
    HealthKind.pool: _pool,
    HealthKind.psu: _psu,
    HealthKind.sensor: _sensor,
    HealthKind.disk: _disk,
    HealthKind.container: _container,
    HealthKind.unit: _unit,
}


def evaluate(
    kind: HealthKind | str,
    data: dict[str, Any] | None,
    warn: float | None,
    crit: float | None,
    now: datetime,
) -> Result:
    """Compute (state, detail) for one item; override thresholds replace the defaults."""
    try:
        kind = HealthKind(kind)
        parsed = DATA_SCHEMAS[kind].model_validate(data or {})
    except (ValueError, ValidationError):
        return UNKNOWN, "missing or invalid data"
    return _RULES[kind](parsed, warn, crit, now)


def evaluate_item(item: HealthItem, now: datetime) -> Result:
    """State of a stored item, including staleness for observed (non-manual) sources."""
    if (
        item.source != "manual"
        and item.observed_at is not None
        and now - aware(item.observed_at) > STALE_AFTER
    ):
        return UNKNOWN, "stale"
    return evaluate(item.kind, item.data, item.warn_override, item.crit_override, now)


def upsert_cert(
    session: Session, node_id: int, name: str, info: dict[str, Any], now: datetime
) -> HealthItem:
    """Create or refresh the `check`-sourced cert item for a node."""
    item = session.scalar(
        select(HealthItem).where(
            HealthItem.node_id == node_id,
            HealthItem.kind == HealthKind.cert,
            HealthItem.name == name,
            HealthItem.source == "check",
        )
    )
    if item is None:
        item = HealthItem(node_id=node_id, kind=HealthKind.cert, name=name, source="check")
        session.add(item)
    item.data = info
    item.observed_at = now
    item.state, item.detail = evaluate_item(item, now)
    session.commit()
    return item
