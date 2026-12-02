"""State rules for backup jobs, UPS devices and pending updates. Pure; `now` is passed in."""

from collections.abc import Iterable
from datetime import UTC, datetime

BACKUP_SEVERITY = {"failed": 0, "warn": 1, "unknown": 2, "ok": 3}
UPDATE_SEVERITY = {"security": 0, "pending": 1, "ok": 2}
UPS_LOAD_WARN = 80.0
UPS_BATTERY_WARN = 50.0


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


def backup_age_hours(last_run_at: datetime | None, now: datetime) -> float | None:
    if last_run_at is None:
        return None
    return round(max((_aware(now) - _aware(last_run_at)).total_seconds(), 0) / 3600, 2)


def backup_state(
    last_status: str, last_run_at: datetime | None, max_age_hours: int, now: datetime
) -> tuple[float | None, str]:
    """Return (age_hours, state) for one backup job."""
    age = backup_age_hours(last_run_at, now)
    if age is None:
        return None, "unknown"
    if last_status == "failed":
        return age, "failed"
    if last_status == "success":
        return age, "ok" if age <= max_age_hours else "warn"
    if last_status == "running":
        return age, "warn" if age > max_age_hours else "ok"
    return age, "unknown"


def worst_backup_state(states: Iterable[str]) -> str:
    return min(states, key=lambda s: BACKUP_SEVERITY[s], default="unknown")


def ups_state(
    *,
    on_battery: bool,
    load_pct: float | None,
    runtime_s: int | None,
    battery_pct: float | None,
    warn_runtime_s: int,
) -> str:
    if on_battery:
        return "on_battery"
    if load_pct is None and runtime_s is None and battery_pct is None:
        return "unknown"
    if (
        (runtime_s is not None and runtime_s < warn_runtime_s)
        or (load_pct is not None and load_pct >= UPS_LOAD_WARN)
        or (battery_pct is not None and battery_pct < UPS_BATTERY_WARN)
    ):
        return "warn"
    return "ok"


def node_update_state(security_flags: Iterable[bool]) -> tuple[int, int, str]:
    """Return (security_count, total, state) for one node's pending updates."""
    flags = list(security_flags)
    security = sum(1 for f in flags if f)
    state = "security" if security else "pending" if flags else "ok"
    return security, len(flags), state
