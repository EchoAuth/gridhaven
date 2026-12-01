from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from gridhaven.config import Settings, get_settings
from gridhaven.main import create_app


def test_health() -> None:
    with TestClient(create_app()) as client:
        res = client.get("/api/health")
    assert res.status_code == 200
    default_name = Settings.model_fields["app_name"].default
    assert res.json() == {
        "status": "ok",
        "version": "0.1.0",
        "app_name": default_name,
        "db": "ok",
    }


def test_startup_creates_db_file(tmp_path: Path) -> None:
    db_file = tmp_path / "data" / "gridhaven.db"
    assert not db_file.exists()
    with TestClient(create_app()):
        assert db_file.is_file()


def test_startup_seeds_when_enabled(monkeypatch: pytest.MonkeyPatch) -> None:
    from sqlalchemy import func, select

    from gridhaven.db import SessionLocal, get_engine
    from gridhaven.models import Canvas

    monkeypatch.setenv("GRIDHAVEN_SEED_DEMO", "true")
    get_settings.cache_clear()
    with TestClient(create_app()):
        with SessionLocal(bind=get_engine()) as s:
            assert s.scalar(select(func.count()).select_from(Canvas)) == 1


def test_meta_uses_env_override(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GRIDHAVEN_APP_NAME", "Foo")
    get_settings.cache_clear()
    with TestClient(create_app()) as client:
        res = client.get("/api/meta")
    assert res.status_code == 200
    assert res.json() == {"app_name": "Foo", "version": "0.1.0"}


def test_spa_fallback(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    static = tmp_path / "dist"
    static.mkdir()
    (static / "index.html").write_text("<html>spa</html>")
    monkeypatch.setenv("GRIDHAVEN_STATIC_DIR", str(static))
    get_settings.cache_clear()
    client = TestClient(create_app())
    res = client.get("/some/route")
    assert res.status_code == 200
    assert "spa" in res.text
    assert client.get("/").status_code == 200


def test_unknown_api_route_is_json_404(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    static = tmp_path / "dist"
    static.mkdir()
    (static / "index.html").write_text("<html>spa</html>")
    monkeypatch.setenv("GRIDHAVEN_STATIC_DIR", str(static))
    get_settings.cache_clear()
    res = TestClient(create_app()).get("/api/x")
    assert res.status_code == 404
    assert res.headers["content-type"].startswith("application/json")


# --- health state rules -------------------------------------------------------------------

from datetime import UTC, datetime, timedelta  # noqa: E402

from gridhaven.health import evaluate, evaluate_item  # noqa: E402
from gridhaven.models import HealthItem, HealthKind, HealthState  # noqa: E402

NOW = datetime(2026, 6, 1, 12, 0, tzinfo=UTC)
OK, WARN, DEG, UNK = (
    HealthState.ok,
    HealthState.warn,
    HealthState.degraded,
    HealthState.unknown,
)


def ev(kind: str, data: dict, warn: float | None = None, crit: float | None = None):
    return evaluate(HealthKind(kind), data, warn, crit, NOW)


def cert(days: float) -> dict:
    return {"expires_at": (NOW + timedelta(days=days)).isoformat()}


@pytest.mark.parametrize(
    ("days", "state"),
    [(-1, DEG), (0.5, DEG), (6.99, DEG), (7, WARN), (29.99, WARN), (30, OK), (90, OK)],
)
def test_cert_edges(days: float, state: HealthState) -> None:
    assert ev("cert", cert(days))[0] == state


def test_cert_detail_and_overrides() -> None:
    assert ev("cert", cert(12.5)) == (WARN, "expires in 12 days")
    assert ev("cert", cert(-3.5))[1] == "expired 3 days ago"
    assert ev("cert", cert(20), warn=14)[0] == OK
    assert ev("cert", cert(20), warn=14, crit=21)[0] == DEG
    # naive timestamps are read as UTC
    naive = {"expires_at": (NOW + timedelta(days=60)).replace(tzinfo=None).isoformat()}
    assert ev("cert", naive)[0] == OK


@pytest.mark.parametrize(
    ("data", "state"),
    [
        ({"used_pct": 79.9, "status": "online"}, OK),
        ({"used_pct": 80, "status": "online"}, WARN),
        ({"used_pct": 89.9, "status": "online"}, WARN),
        ({"used_pct": 90, "status": "online"}, DEG),
        ({"used_pct": 10, "status": "degraded"}, DEG),
        ({"used_pct": 10, "status": "faulted"}, DEG),
    ],
)
def test_pool_edges(data: dict, state: HealthState) -> None:
    assert ev("pool", data)[0] == state


def test_pool_scrub_and_override() -> None:
    old = (NOW - timedelta(days=36)).isoformat()
    fresh = (NOW - timedelta(days=35)).isoformat()
    assert ev("pool", {"used_pct": 10, "status": "online", "last_scrub_at": old})[0] == WARN
    assert ev("pool", {"used_pct": 10, "status": "online", "last_scrub_at": fresh})[0] == OK
    assert ev("pool", {"used_pct": 84, "status": "online"}) == (WARN, "pool 84% used")
    assert ev("pool", {"used_pct": 84, "status": "online"}, warn=85, crit=95)[0] == OK
    assert ev("pool", {"used_pct": 84, "status": "online"}, warn=50, crit=80)[0] == DEG


def test_psu() -> None:
    assert ev("psu", {"status": "ok", "watts": 120})[0] == OK
    assert ev("psu", {"status": "failed"})[0] == DEG
    assert ev("psu", {"status": "absent"})[0] == WARN


@pytest.mark.parametrize(
    ("value", "state"), [(69.9, OK), (70, WARN), (84.9, WARN), (85, DEG), (99, DEG)]
)
def test_temp_edges(value: float, state: HealthState) -> None:
    assert ev("sensor", {"type": "temp", "value": value, "unit": "C"})[0] == state


def test_sensor_fan_and_override() -> None:
    assert ev("sensor", {"type": "fan", "value": 0, "unit": "rpm"})[0] == DEG
    assert ev("sensor", {"type": "fan", "value": 1200, "unit": "rpm"})[0] == OK
    assert ev("sensor", {"type": "temp", "value": 60, "unit": "C"}, warn=55, crit=65)[0] == WARN


@pytest.mark.parametrize(
    ("data", "state"),
    [
        ({"smart": "passed"}, OK),
        ({"smart": "failed"}, DEG),
        ({"smart": "passed", "wear_pct": 89}, OK),
        ({"smart": "passed", "wear_pct": 90}, WARN),
        ({"smart": "passed", "wear_pct": 97.9}, WARN),
        ({"smart": "passed", "wear_pct": 98}, DEG),
        ({"smart": "passed", "reallocated": 0}, OK),
        ({"smart": "passed", "reallocated": 1}, WARN),
    ],
)
def test_disk_edges(data: dict, state: HealthState) -> None:
    assert ev("disk", data)[0] == state


def test_disk_override() -> None:
    assert ev("disk", {"smart": "passed", "wear_pct": 60}, warn=50, crit=70)[0] == WARN


@pytest.mark.parametrize(
    ("health", "state"),
    [("healthy", OK), ("none", OK), ("starting", WARN), ("unhealthy", DEG)],
)
def test_container(health: str, state: HealthState) -> None:
    assert ev("container", {"health": health})[0] == state


@pytest.mark.parametrize(
    ("kind", "data"),
    [
        ("cert", {}),
        ("cert", {"expires_at": "not a date"}),
        ("pool", {"used_pct": "x", "status": "online"}),
        ("pool", {"used_pct": 50, "status": "weird"}),
        ("psu", {"status": None}),
        ("sensor", {"type": "temp", "value": 5}),
        ("disk", {"smart": "maybe"}),
        ("container", None),
    ],
)
def test_invalid_data_is_unknown(kind: str, data: dict | None) -> None:
    state, detail = ev(kind, data)  # type: ignore[arg-type]
    assert state == UNK and detail


def test_stale_observations_are_unknown_but_manual_is_not() -> None:
    def item(source: str, age_h: float) -> HealthItem:
        return HealthItem(
            kind=HealthKind.psu,
            name="PSU 1",
            source=source,
            data={"status": "ok"},
            observed_at=NOW - timedelta(hours=age_h),
        )

    assert evaluate_item(item("agent", 23), NOW)[0] == OK
    assert evaluate_item(item("agent", 25), NOW) == (UNK, "stale")
    assert evaluate_item(item("manual", 500), NOW)[0] == OK
