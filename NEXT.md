# Backups, Power, Updates backend (33c1)

Goal: data model and API for three table-first Monitoring pages: last backup per device and its age, UPS load
and runtime, pending updates per device. Manual entry first; plugins push observations via a bulk ingest.
Backend + typed client only, no UI (that is 33c2). Follow `api/health_items.py` / `models/health.py` (32b1)
for style, `source` handling and the ingest pattern. No real collectors in this milestone.

## Files
- `backend/gridhaven/models/ops.py` (export from `models/__init__.py`), all with TimestampMixin, every row
  has `node_id` FK nodes CASCADE (indexed), `source` str(32) default "manual", `notes` text "":
  `BackupJob` (id, name str(128), tool str(64) "" e.g. restic/pbs/borg, target str(255) "",
  last_run_at DateTime(tz) nullable, last_status "success"|"failed"|"running"|"unknown" default unknown,
  last_size_bytes bigint nullable, max_age_hours int default 26; unique node_id+name+source).
  `UpsDevice` (id, name str(128), load_pct float nullable 0..100, runtime_s int nullable >= 0,
  battery_pct float nullable 0..100, on_battery bool false, observed_at nullable, warn_runtime_s int
  default 600; unique node_id+name+source).
  `PendingUpdate` (id, package str(255), current_version str(128) "", new_version str(128) "",
  security bool false, manager str(32) "" e.g. apt/dnf/docker/firmware, observed_at nullable;
  unique node_id+package+manager+source).
- `backend/gridhaven/migrations/versions/0020_ops.py` (down_revision "0019"; every line <= 100 chars).
- `backend/gridhaven/ops/__init__.py`, `ops/state.py` (pure functions, see States below).
- `backend/gridhaven/schemas/ops.py`, `backend/gridhaven/api/ops.py` (router tags "backups", "power",
  "updates"), registered on the `protected` router in `main.py`.
- `seed.py`: NAS gets backup job `nightly-restic` (success, 5 h ago) and one `offsite` (failed, 3 days
  ago); one UPS `ups-rack` on the NAS (load 34, runtime 1800 s, battery 100); 3 pending updates on the
  NAS (one security). Seed stays idempotent.
- `frontend/src/api/types.ts`, `client.ts`, `client.test.ts`; `docs/api.md` section "Backups, Power, Updates".
- `backend/tests/test_ops_state.py`, `backend/tests/test_api_ops.py`; add `backup_jobs`, `ups_devices`,
  `pending_updates` to `EXPECTED` in `test_migrations.py`.

## States (ops/state.py, frozen `now` passed in)
- Backup: `age_hours` (null if never run). state `ok` if last_status success and age <= max_age_hours;
  `warn` if success but age > max_age_hours, or running for > max_age_hours; `failed` if last_status
  failed; `unknown` if never run.
- UPS: state `on_battery` if on_battery; `warn` if runtime_s < warn_runtime_s or load_pct >= 80 or
  battery_pct < 50; `ok` otherwise; `unknown` if load, runtime and battery are all null.
- Node updates: `security_count`, `total`, state `security` if any security, `pending` if total > 0,
  else `ok`.

## API (all filterable by `canvas_id` via join on nodes, and `node_id`)
- `GET /api/backups` -> `BackupJobOut[]` {id, node_id, node_label, name, tool, target, last_run_at,
  last_status, last_size_bytes, max_age_hours, source, notes, age_hours, state}; `problems=true` returns
  only warn/failed. `POST /api/backups`, `PATCH/DELETE /api/backups/{id}`.
- `GET /api/backups/summary?canvas_id=` -> per node {node_id, node_label, jobs, newest_success_at,
  worst_state}; nodes without jobs omitted.
- `GET /api/ups` -> `UpsOut[]` {... fields, node_label, state}; `POST`, `PATCH/DELETE /api/ups/{id}`.
- `GET /api/updates` -> `PendingUpdateOut[]` {... fields, node_label}; `security=true` filter.
  `POST`, `PATCH/DELETE /api/updates/{id}`.
  `GET /api/updates/summary?canvas_id=` -> per node {node_id, node_label, total, security_count, state}.
- Plugin ingest, one per kind: `POST /api/nodes/{id}/backups/observations`, `/ups/observations`,
  `/updates/observations`, body {source, items (<= 500)} -> {created, updated, removed}. source
  "manual" or blank -> 422. Upsert by the unique key within (node, source). For updates only, rows of
  that node+source missing from the batch are deleted (`removed`), since the batch is the full list.
- Errors: unknown node -> 404; duplicate unique key on POST -> 409; pct out of 0..100, negative
  runtime/size/max_age -> 422; PATCH cannot change `source`.
- Client: `listBackups, createBackup, updateBackup, deleteBackup, backupSummary, listUps, createUps,
  updateUps, deleteUps, listUpdates, createUpdate, updateUpdate, deleteUpdate, updateSummary`.

## Acceptance criteria
1. `cd backend && ruff check . && ruff format --check . && pytest` pass; `alembic upgrade head`,
   `downgrade -1`, `upgrade head` work on a fresh DB; migration lines <= 100 chars.
2. Backup states with frozen clock: success 5 h ago (max 26) ok; success 30 h ago warn; failed -> failed;
   never run -> unknown; `problems=true` returns only warn/failed rows.
3. UPS: runtime 300 with warn 600 -> warn; on_battery -> on_battery; load 101 -> 422.
4. Updates ingest: batch of 3 from source "apt" -> created 3; second batch of 2 (one changed version) ->
   updated 2, removed 1; manual rows on the same node untouched; source "manual" -> 422.
5. Duplicate backup name on same node+source -> 409; unknown node -> 404; summaries match seeded data.
6. All endpoints 401 without a session; client.test.ts covers every new method's path and verb;
   `cd frontend && npm run lint && npm run typecheck && npm test && npm run build` pass.
