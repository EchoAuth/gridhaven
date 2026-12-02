# Configs and Logs backend (33c3)

Goal: store config snapshots per device (deduped by sha256, unified diff between two) and syslog/journal
log lines per device (bulk ingest, retention cap, tail with filters). Backend + typed client only, no UI
(that is 33c4). Follow `api/ops.py`, `models/ops.py`, `schemas/ops.py` (33c1) for style, `source`
handling, canvas_id/node_id filtering via join on nodes, and the `protected` router registration.

## Files
- `backend/gridhaven/models/configlogs.py` (export from `models/__init__.py`):
  `ConfigSnapshot` (TimestampMixin; id, node_id FK nodes CASCADE indexed, name str(128) default "running"
  e.g. running/startup/compose/nginx, content Text, sha256 str(64), size_bytes int, source str(32)
  default "manual", notes Text ""; index node_id+name+created_at).
  `LogEntry` (id, node_id FK nodes CASCADE, ts DateTime(tz) indexed, received_at DateTime(tz),
  severity int 0..7 (syslog: 0 emerg .. 7 debug), facility str(32) "", app str(64) "", host str(255) "",
  message Text, source str(32) default "manual"; index node_id+ts).
- `backend/gridhaven/migrations/versions/0021_configs_logs.py` (down_revision "0020"; lines <= 100 chars).
- `backend/gridhaven/configlogs/__init__.py`, `configlogs/diff.py`: pure `unified_diff(a, b, a_label,
  b_label, context=3) -> str` (difflib) and `diff_stats(diff) -> {added, removed}`.
- `backend/gridhaven/config.py`: `log_max_rows_per_node: int = 50000`, `log_retention_days: int = 30`,
  `config_max_bytes: int = 1024 * 1024`. Document in `.env.example`.
- `backend/gridhaven/schemas/configlogs.py`, `backend/gridhaven/api/configlogs.py` (tags "configs",
  "logs"), registered on `protected` in `main.py`.
- Retention: `prune_logs(session, now)` in `configlogs/retention.py`, deletes rows older than
  `log_retention_days` and, per node, rows beyond `log_max_rows_per_node` (oldest first). Called after
  each ingest for that node, and from the existing check-results retention sweep if one exists.
- `seed.py`: router gets 2 snapshots `running` (second changes 2 lines); NAS gets ~20 log lines with
  mixed severities. Seed stays idempotent.
- `frontend/src/api/types.ts`, `client.ts`, `client.test.ts`; `docs/api.md` section "Configs and Logs".
- Tests: `backend/tests/test_configlogs_diff.py`, `backend/tests/test_api_configlogs.py`; add
  `config_snapshots`, `log_entries` to `EXPECTED` in `test_migrations.py`.

## API
- `GET /api/configs?canvas_id=&node_id=&name=` -> `ConfigSnapshotOut[]` {id, node_id, node_label, name,
  sha256, size_bytes, source, notes, created_at} (no content), newest first.
- `GET /api/configs/{id}` -> `ConfigSnapshotDetail` (Out + content).
- `POST /api/nodes/{id}/configs` body {name, content, notes?, source?} -> 201 `{snapshot, created: true}`;
  if the newest snapshot for node+name has the same sha256 -> 200 `{snapshot: <existing>, created: false}`.
  Content > `config_max_bytes` -> 413; content not valid UTF-8 / contains NUL -> 422.
- `POST /api/nodes/{id}/configs/upload` multipart `file` + form `name` -> same as above.
- `PATCH /api/configs/{id}` {notes, name}; `DELETE /api/configs/{id}` -> 204.
- `GET /api/configs/diff?a=&b=` -> {a: Out, b: Out, diff: str, added, removed, identical: bool};
  snapshots on different nodes are allowed; unknown id -> 404.
- `GET /api/logs?canvas_id=&node_id=&severity_max=&q=&app=&since=&before_id=&limit=` -> `LogEntryOut[]`
  {id, node_id, node_label, ts, received_at, severity, facility, app, host, message, source}, newest
  first; `limit` default 200, max 1000; `q` case-insensitive substring on message; `before_id` for
  paging; `severity_max=3` returns 0..3.
- `POST /api/nodes/{id}/logs` body {source, entries (<= 2000): {ts?, severity?, facility?, app?, host?,
  message}} -> {accepted, pruned}. ts defaults to now; severity default 6; message stripped, empty -> 422.
- `POST /api/nodes/{id}/logs/raw` text/plain body of RFC 3164/5424 syslog lines (max 2000 lines):
  parse `<PRI>` into facility/severity, timestamp, host, app; unparseable lines kept as message with
  severity 6 -> {accepted, pruned}.
- `DELETE /api/nodes/{id}/logs` -> 204 (clear a node's logs).
- Errors: unknown node -> 404; severity outside 0..7 -> 422; limit > 1000 -> 422.
- Client: `listConfigs, getConfig, createConfig, uploadConfig, updateConfig, deleteConfig, diffConfigs,
  listLogs, ingestLogs, clearLogs`.

## Acceptance criteria
1. `cd backend && ruff check . && ruff format --check . && pytest` pass; `alembic upgrade head`,
   `downgrade -1`, `upgrade head` work on a fresh DB; migration lines <= 100 chars.
2. Posting identical content twice for node+name -> second returns 200 created=false, one row; changing
   one line -> 201 and diff reports added 1, removed 1, identical false; diff of a snapshot with itself
   -> identical true, empty diff.
3. Content over `config_max_bytes` (monkeypatched small) -> 413; NUL byte -> 422.
4. Ingesting 30 lines with `log_max_rows_per_node` set to 25 -> accepted 30, pruned 5, oldest gone;
   lines older than retention are pruned.
5. Raw syslog `<34>Oct 11 22:14:15 mymachine su: 'su root' failed` -> facility "auth", severity 2,
   host "mymachine", app "su"; a garbage line is stored with severity 6.
6. Filters: severity_max, q, app, node_id, canvas_id, before_id paging each covered by a test.
7. All endpoints 401 without a session; client.test.ts covers every new method's path and verb;
   `cd frontend && npm run lint && npm run typecheck && npm test && npm run build` pass.
