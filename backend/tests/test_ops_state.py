from datetime import UTC, datetime, timedelta

from gridhaven.ops.state import (
    backup_state,
    node_update_state,
    ups_state,
    worst_backup_state,
)

NOW = datetime(2026, 6, 1, 12, 0, tzinfo=UTC)


def ago(hours: float) -> datetime:
    return NOW - timedelta(hours=hours)


def test_backup_states() -> None:
    assert backup_state("success", ago(5), 26, NOW) == (5.0, "ok")
    assert backup_state("success", ago(26), 26, NOW) == (26.0, "ok")
    assert backup_state("success", ago(30), 26, NOW) == (30.0, "warn")
    assert backup_state("failed", ago(1), 26, NOW) == (1.0, "failed")
    assert backup_state("running", ago(1), 26, NOW)[1] == "ok"
    assert backup_state("running", ago(40), 26, NOW)[1] == "warn"
    assert backup_state("unknown", ago(1), 26, NOW)[1] == "unknown"
    assert backup_state("success", None, 26, NOW) == (None, "unknown")


def test_backup_naive_datetime_is_utc() -> None:
    naive = ago(2).replace(tzinfo=None)
    assert backup_state("success", naive, 26, NOW) == (2.0, "ok")


def test_worst_backup_state() -> None:
    assert worst_backup_state(["ok", "warn", "failed"]) == "failed"
    assert worst_backup_state(["ok", "unknown"]) == "unknown"
    assert worst_backup_state([]) == "unknown"


def ups(**kw):
    base = {
        "on_battery": False,
        "load_pct": 30.0,
        "runtime_s": 1800,
        "battery_pct": 100.0,
        "warn_runtime_s": 600,
    }
    return ups_state(**(base | kw))


def test_ups_states() -> None:
    assert ups() == "ok"
    assert ups(on_battery=True) == "on_battery"
    assert ups(runtime_s=300) == "warn"
    assert ups(runtime_s=600) == "ok"
    assert ups(load_pct=80) == "warn"
    assert ups(battery_pct=49) == "warn"
    assert ups(load_pct=None, runtime_s=None, battery_pct=None) == "unknown"
    assert ups(load_pct=None, runtime_s=None, battery_pct=None, on_battery=True) == "on_battery"


def test_node_update_state() -> None:
    assert node_update_state([]) == (0, 0, "ok")
    assert node_update_state([False, False]) == (0, 2, "pending")
    assert node_update_state([False, True]) == (1, 2, "security")
