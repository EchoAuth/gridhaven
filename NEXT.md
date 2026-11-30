# Data model, migrations and demo seed

## Goal
Add the persistent data layer: SQLAlchemy 2.0 models for every domain table, an Alembic baseline
migration, a DB session dependency, and a `gridhaven seed-demo` command that fills a demo canvas.
No new REST endpoints beyond extending `/api/health` (milestone 3 does CRUD).

## Files
- `backend/pyproject.toml`: add deps `sqlalchemy>=2.0`, `alembic`; add `[project.scripts] gridhaven = "gridhaven.cli:main"`.
  Ship migrations in the package (`[tool.setuptools.package-data] gridhaven = ["migrations/*.ini", "migrations/**/*.py", "migrations/script.py.mako"]`).
- `backend/gridhaven/config.py`: add `database_url: str | None = None`; property `db_url` returns it or `sqlite:///{data_dir}/gridhaven.db`.
- `backend/gridhaven/db.py`: `get_engine()` (cached per URL; SQLite: `check_same_thread=False`, on-connect `PRAGMA foreign_keys=ON`, `PRAGMA journal_mode=WAL`), `SessionLocal`, FastAPI dependency `get_session()` yielding a `Session`, `Base = DeclarativeBase` with naming convention for constraints, `TimestampMixin` (`created_at`, `updated_at`, UTC).
- `backend/gridhaven/models/__init__.py` re-exporting all models; one module per area: `canvas.py`, `check.py`, `docs.py`, `auth.py`, `setting.py`.
- `backend/gridhaven/migrations/` (`alembic.ini` inside package, `env.py` using `Base.metadata` and `get_settings().db_url`, `render_as_batch=True` for SQLite), `versions/0001_baseline.py` hand-checked autogenerate output.
- `backend/gridhaven/migrate.py`: `upgrade_to_head(url)` programmatic Alembic call; called from `create_app()` startup (lifespan) so the app self-migrates, creating `data_dir` if missing.
- `backend/gridhaven/seed.py`: `seed_demo(session) -> bool` idempotent (no-op, returns False, if any canvas exists).
- `backend/gridhaven/cli.py`: argparse with subcommands `migrate`, `seed-demo`. `GRIDHAVEN_SEED_DEMO=true` env setting also seeds on startup when DB is empty. Add to `.env.example` as `GRIDHAVEN_SEED_DEMO=true`.
- `backend/tests/conftest.py`: move env fixture here; per-test temp SQLite file DB.
- `backend/tests/test_models.py`, `backend/tests/test_migrations.py`, `backend/tests/test_seed.py`.
- `Makefile`: add `migrate` and `seed` targets.

## Models (integer `id` PK, all with timestamps unless noted)
- `Canvas`: name (unique, 1-80), description, viewport_json (x, y, zoom), is_default bool.
- `Zone`: canvas_id FK cascade, name, kind enum(`zone`,`vlan`), vlan_id int null, color token str, x, y, width, height.
- `Node`: canvas_id FK cascade, zone_id FK null set-null, type enum(`server`,`vm`,`container`,`switch`,`router`,`ap`,`nas`,`iot`,`service`), label, hostname, ip (str), mac, notes, x, y float, parent_id self-FK null (VM on host), meta_json dict.
- `Link`: canvas_id FK cascade, source_id/target_id FK node cascade, kind enum(`ethernet`,`wifi`,`vlan`,`virtual`), label, vlan_id null, speed_mbps null. Check constraint source_id != target_id.
- `Check`: node_id FK cascade, kind enum(`icmp`,`tcp`,`http`), target, port null, expect_status null, keyword null, interval_s (default 60, >=10), timeout_s (default 5), enabled, last_state enum(`up`,`down`,`unknown`) default unknown, last_change_at.
- `CheckResult` (no updated_at): check_id FK cascade, at (indexed), state, latency_ms float null, detail str. Index (check_id, at).
- `Page`: slug unique, title, body_md, node_id FK null unique set-null (device page). `PageRevision` (no updated_at): page_id FK cascade, rev int, title, body_md, created_at; unique (page_id, rev).
- `User`: username unique, password_hash, last_login_at. `ApiToken`: name, token_hash unique, prefix(8), last_used_at, revoked bool. `Setting`: key PK str, value_json.
- FTS5 (`pages_fts`) is NOT in this milestone; milestone 16 adds it.

## Demo seed content (realistic homelab, no lorem)
Canvas "Home lab" (default). Zones: "Core" (zone), "VLAN 20 Servers", "VLAN 30 IoT". Nodes: router `edge-gw` 192.168.1.1,
switch `core-sw`, AP `ap-hall`, server `pve-01` with VMs `vm-docker`, `vm-ha`, container `ct-pihole`, NAS `nas-01`,
IoT `plug-office`, service `grafana`. 10+ links using all 4 link kinds. Checks: icmp on router, tcp 8006 on pve-01, http on grafana.
One free-form page "Network overview" with a `[[pve-01]]` link, and device page for `pve-01`; each with revision 1.

## Acceptance criteria (pytest)
- `alembic upgrade head` on empty SQLite creates all 11 tables; `downgrade base` drops them; autogenerate compare against `Base.metadata` reports no diff.
- Deleting a canvas cascades nodes, links, zones; deleting a node cascades its links and checks; FK enforcement is on.
- Link with source_id == target_id raises IntegrityError.
- `seed_demo` creates expected counts (1 canvas, 3 zones, 10 nodes, >=10 links, 3 checks, 2 pages) and a second call returns False with no new rows.
- `gridhaven migrate` and `gridhaven seed-demo` exit 0 against a temp `GRIDHAVEN_DATA_DIR`.
- App startup creates the DB file; `/api/health` adds `"db": "ok"` (keep existing keys; update test_health).
- `make lint test build` green; ruff format clean.
