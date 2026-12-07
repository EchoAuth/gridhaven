from pathlib import Path

from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import create_engine, inspect

from gridhaven import models  # noqa: F401
from gridhaven.db import Base
from gridhaven.migrate import alembic_config, upgrade_to_head

EXPECTED = {
    "canvases",
    "enrolment_keys",
    "agent_tokens",
    "agents",
    "agent_metrics",
    "agent_metric_rollups",
    "zones",
    "nodes",
    "links",
    "checks",
    "check_results",
    "pages",
    "page_revisions",
    "users",
    "api_tokens",
    "settings",
    "scan_jobs",
    "discovered_hosts",
    "node_events",
    "device_models",
    "node_ports",
    "cables",
    "bonds",
    "snmp_configs",
    "health_items",
    "backup_jobs",
    "ups_devices",
    "pending_updates",
    "alert_rules",
    "alert_targets",
    "alerts",
    "alert_messages",
    "racks",
    "rack_units",
    "floor_plans",
    "floor_pins",
    "vlans",
    "subnets",
    "ip_leases",
    "domains",
    "dns_records",
    "exposures",
    "config_snapshots",
    "log_entries",
    "media_files",
    "node_specs",
    "node_storage",
    "node_nics",
}


def _tables(url: str) -> set[str]:
    engine = create_engine(url)
    try:
        names = inspect(engine).get_table_names()
        return {n for n in names if not n.startswith("pages_fts")} - {"alembic_version"}
    finally:
        engine.dispose()


def _include_name(name, type_, parent_names) -> bool:  # type: ignore[no-untyped-def]
    return not (type_ == "table" and name is not None and name.startswith("pages_fts"))


def test_upgrade_and_downgrade(tmp_path: Path) -> None:
    url = f"sqlite:///{tmp_path / 'm.db'}"
    cfg = alembic_config(url)
    command.upgrade(cfg, "head")
    assert _tables(url) == EXPECTED
    command.downgrade(cfg, "base")
    assert _tables(url) == set()


def test_upgrade_creates_missing_directory(tmp_path: Path) -> None:
    url = f"sqlite:///{tmp_path / 'nested' / 'dir' / 'm.db'}"
    upgrade_to_head(url)
    assert (tmp_path / "nested" / "dir" / "m.db").is_file()


def test_models_match_migration(tmp_path: Path) -> None:
    url = f"sqlite:///{tmp_path / 'm.db'}"
    upgrade_to_head(url)
    engine = create_engine(url)
    with engine.connect() as conn:
        ctx = MigrationContext.configure(
            conn, opts={"compare_type": True, "include_name": _include_name}
        )
        assert compare_metadata(ctx, Base.metadata) == []
    engine.dispose()


def test_session_epoch_migration_round_trip(tmp_path: Path) -> None:
    url = f"sqlite:///{tmp_path / 'm.db'}"
    cfg = alembic_config(url)
    command.upgrade(cfg, "0028")
    engine = create_engine(url)
    with engine.begin() as conn:
        conn.exec_driver_sql(
            "INSERT INTO users (username, password_hash, created_at, updated_at)"
            " VALUES ('admin', 'x', '2026-01-01', '2026-01-01')"
        )
    command.upgrade(cfg, "0029")
    with engine.connect() as conn:
        assert conn.exec_driver_sql("SELECT session_epoch FROM users").scalar() == 0
    command.downgrade(cfg, "0028")
    assert "session_epoch" not in {c["name"] for c in inspect(engine).get_columns("users")}
    engine.dispose()


def test_layout_saved_migration_keeps_existing_canvases(tmp_path: Path) -> None:
    url = f"sqlite:///{tmp_path / 'm.db'}"
    cfg = alembic_config(url)
    command.upgrade(cfg, "0003")
    engine = create_engine(url)
    with engine.begin() as conn:
        conn.exec_driver_sql(
            "INSERT INTO canvases (name, description, viewport_json, is_default,"
            " created_at, updated_at)"
            " VALUES ('old', '', '{}', 0, '2026-01-01', '2026-01-01')"
        )
    command.upgrade(cfg, "0004")
    with engine.connect() as conn:
        assert conn.exec_driver_sql("SELECT layout_saved FROM canvases").scalar() == 1
    command.downgrade(cfg, "0003")
    assert "layout_saved" not in {c["name"] for c in inspect(engine).get_columns("canvases")}
    engine.dispose()


def test_node_events_migration_round_trip(tmp_path: Path) -> None:
    url = f"sqlite:///{tmp_path / 'm.db'}"
    cfg = alembic_config(url)
    command.upgrade(cfg, "0006")
    engine = create_engine(url)
    assert "node_events" in inspect(engine).get_table_names()
    index_cols = {tuple(i["column_names"]) for i in inspect(engine).get_indexes("node_events")}
    assert ("canvas_id", "at") in index_cols
    command.downgrade(cfg, "0005")
    assert "node_events" not in inspect(engine).get_table_names()
    engine.dispose()


def test_device_models_migration_round_trip(tmp_path: Path) -> None:
    url = f"sqlite:///{tmp_path / 'm.db'}"
    cfg = alembic_config(url)
    command.upgrade(cfg, "0007")
    engine = create_engine(url)
    assert "device_models" in inspect(engine).get_table_names()
    assert "model_slug" in {c["name"] for c in inspect(engine).get_columns("nodes")}
    command.downgrade(cfg, "0006")
    assert "device_models" not in inspect(engine).get_table_names()
    assert "model_slug" not in {c["name"] for c in inspect(engine).get_columns("nodes")}
    engine.dispose()


def test_node_ports_migration_round_trip(tmp_path: Path) -> None:
    url = f"sqlite:///{tmp_path / 'm.db'}"
    cfg = alembic_config(url)
    command.upgrade(cfg, "0008")
    engine = create_engine(url)
    cols = {c["name"] for c in inspect(engine).get_columns("node_ports")}
    assert {"node_id", "group_id", "number", "source", "poe_watts", "observed_at"} <= cols
    uniques = {
        tuple(u["column_names"]) for u in inspect(engine).get_unique_constraints("node_ports")
    }
    assert ("node_id", "group_id", "number", "source") in uniques
    command.downgrade(cfg, "0007")
    assert "node_ports" not in inspect(engine).get_table_names()
    engine.dispose()


def test_cables_migration_round_trip(tmp_path: Path) -> None:
    url = f"sqlite:///{tmp_path / 'm.db'}"
    cfg = alembic_config(url)
    command.upgrade(cfg, "0009")
    engine = create_engine(url)
    cols = {c["name"] for c in inspect(engine).get_columns("cables")}
    assert {"a_node_id", "b_port_key", "b_side", "link_id", "color"} <= cols
    uniques = {tuple(u["column_names"]) for u in inspect(engine).get_unique_constraints("cables")}
    assert ("a_node_id", "a_port_key", "a_side") in uniques
    command.downgrade(cfg, "0008")
    assert "cables" not in inspect(engine).get_table_names()
    engine.dispose()


def test_bonds_migration_round_trip(tmp_path: Path) -> None:
    url = f"sqlite:///{tmp_path / 'm.db'}"
    cfg = alembic_config(url)
    command.upgrade(cfg, "0010")
    engine = create_engine(url)
    assert "bonds" in inspect(engine).get_table_names()
    assert "bond_id" in {c["name"] for c in inspect(engine).get_columns("cables")}
    command.downgrade(cfg, "0009")
    assert "bonds" not in inspect(engine).get_table_names()
    assert "bond_id" not in {c["name"] for c in inspect(engine).get_columns("cables")}
    command.upgrade(cfg, "head")
    assert "bonds" in inspect(engine).get_table_names()
    engine.dispose()


def test_port_observation_columns(tmp_path: Path) -> None:
    url = f"sqlite:///{tmp_path / 'o.db'}"
    cfg = alembic_config(url)
    command.upgrade(cfg, "head")
    engine = create_engine(url)
    cols = {c["name"] for c in inspect(engine).get_columns("node_ports")}
    assert {
        "remote_chassis_id",
        "remote_port_id",
        "remote_name",
        "remote_ip",
        "remote_macs",
    } <= cols
    engine.dispose()
    command.downgrade(cfg, "0010")
    engine = create_engine(url)
    cols = {c["name"] for c in inspect(engine).get_columns("node_ports")}
    assert not cols & {"remote_chassis_id", "remote_macs"}
    engine.dispose()


def test_snmp_configs_table(tmp_path: Path) -> None:
    url = f"sqlite:///{tmp_path / 's.db'}"
    cfg = alembic_config(url)
    command.upgrade(cfg, "head")
    engine = create_engine(url)
    cols = {c["name"] for c in inspect(engine).get_columns("snmp_configs")}
    assert {"node_id", "secret_enc", "interval_s", "last_error", "v3_priv_proto"} <= cols
    command.downgrade(cfg, "0011")
    assert "snmp_configs" not in inspect(engine).get_table_names()
    command.upgrade(cfg, "head")
    assert "snmp_configs" in inspect(engine).get_table_names()
    engine.dispose()


def test_health_items_migration_round_trip(tmp_path: Path) -> None:
    url = f"sqlite:///{tmp_path / 'h.db'}"
    cfg = alembic_config(url)
    command.upgrade(cfg, "0013")
    engine = create_engine(url)
    insp = inspect(engine)
    cols = {c["name"] for c in insp.get_columns("health_items")}
    assert {"node_id", "kind", "name", "source", "data", "state", "detail"} <= cols
    assert {"observed_at", "warn_override", "crit_override"} <= cols
    uniques = {tuple(u["column_names"]) for u in insp.get_unique_constraints("health_items")}
    assert ("node_id", "kind", "name", "source") in uniques
    assert ["node_id"] in [i["column_names"] for i in insp.get_indexes("health_items")]
    command.downgrade(cfg, "0012")
    assert "health_items" not in inspect(engine).get_table_names()
    command.upgrade(cfg, "head")
    assert "health_items" in inspect(engine).get_table_names()
    engine.dispose()
