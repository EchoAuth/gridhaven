# Status check engine (10)

Goal: backend-only. Per-node checks (ICMP, TCP, HTTP(S) status/keyword) run by an async scheduler,
results stored with retention, CRUD + run-now + history API, and an in-process event bus that
milestone 11 will expose over SSE. Models `Check`/`CheckResult` already exist (models/check.py);
no migration needed unless you add a column (then add Alembic revision 0002).

Files
- `backend/pyproject.toml`: move `httpx` into runtime `dependencies` (keep it in dev too is fine).
- `backend/gridhaven/config.py`: add `checks_enabled: bool = True`, `check_retention_days: int = 14`,
  `check_tick_s: float = 1.0`. Document all three in `.env.example` (`GRIDHAVEN_CHECKS_ENABLED`, ...).
- `backend/gridhaven/checks/__init__.py`, `probes.py`, `scheduler.py`, `events.py` (new).
- `backend/gridhaven/schemas/check.py` (new) + export from `schemas/__init__.py`.
- `backend/gridhaven/api/checks.py` (new), register in `main.py` with OpenAPI tag
  `{"name": "checks", "description": "Status checks, run-now and result history."}`.
- `main.py` lifespan: start scheduler task when `checks_enabled`, cancel it cleanly on shutdown.
- `tests/conftest.py`: set `GRIDHAVEN_CHECKS_ENABLED=false` in `_env`.
- Tests: `tests/test_probes.py`, `tests/test_scheduler.py`, `tests/test_api_checks.py`.

Probes (`probes.py`), all `async def probe_x(check) -> ProbeResult(state, latency_ms, detail)`
- ICMP: run system `ping -c 1 -W <timeout_s> <target>` via `asyncio.create_subprocess_exec`
  (never a shell). Exit 0 -> up, latency parsed from `time=` (None if absent). Non-zero -> down.
  `ping` binary missing (`shutil.which`) -> `unknown`, detail `"ping not available"`.
- TCP: `asyncio.wait_for(asyncio.open_connection(target, port), timeout_s)`; close writer. Refused or
  timeout -> down with detail `"connection refused"` / `"timeout"`.
- HTTP: `httpx.AsyncClient(timeout=timeout_s, follow_redirects=True, verify=False)` GET target.
  Up when status == expect_status (if set) else 200..399, AND keyword (if set) occurs in body text
  (first 1 MiB). Detail e.g. `"HTTP 503"`, `"keyword not found"`. Errors -> down, detail = exception
  class name. Detail always truncated to 500 chars.
- `run_probe(check)` dispatches on kind; any unexpected exception -> `unknown`, never raises.

Scheduler (`scheduler.py`)
- `async def run_check(session, check, now=None) -> CheckResult`: probe, insert result, and on state
  change from `last_state` set `last_state`, `last_change_at`, then `events.publish({"type":
  "check_state", "check_id", "node_id", "state", "previous", "at"})`. Commit.
- `async def run_due(session_factory, now) -> int`: runs every enabled check whose last result is
  older than `interval_s` (or has none); returns count. Probes run concurrently (`asyncio.gather`,
  semaphore 32); DB writes sequential. Each DB op in its own short session.
- `def purge_old(session, now, days) -> int`: deletes results older than retention; called at
  most once per hour by the loop.
- `async def scheduler_loop(settings)`: `while True: run_due; maybe purge; sleep(check_tick_s)`;
  logs and continues on any exception.
`events.py`: `subscribe() -> asyncio.Queue` (maxsize 100, drop oldest when full), `unsubscribe(q)`,
`publish(event: dict)`.

API (all under `/api`, tag `checks`)
- `GET  /nodes/{node_id}/checks` -> `CheckRead[]`; `POST /nodes/{node_id}/checks` body `CheckCreate`
  -> 201 `CheckRead`. 404 for unknown node.
- `GET|PATCH|DELETE /checks/{id}` (PATCH body `CheckUpdate`, all optional; DELETE -> 204).
- `POST /checks/{id}/run` -> `CheckResultRead` (runs now, regardless of `enabled`).
- `GET /checks/{id}/results?limit=100&since=<iso>` -> newest first, limit 1..1000.
- `GET /canvases/{id}/status` -> `[{"node_id": int, "state": "up|down|unknown", "checks": int}]`
  for nodes with at least one enabled check; node state = down if any down, else unknown if any
  unknown, else up.
`CheckCreate`: `kind`, `target` (1..255), `port`, `expect_status` (100..599), `keyword`,
`interval_s` (10..86400, default 60), `timeout_s` (1..60, default 5, must be < interval_s),
`enabled` (default true). Rules -> 422: tcp needs port 1..65535; icmp/http must not set port;
http target must start with `http://` or `https://`; `expect_status`/`keyword` only for http.
PATCH re-validates the merged object. `CheckRead` adds `id, node_id, last_state, last_change_at,
created_at, updated_at` (UTC-aware like `_Read`). `CheckResultRead`: `id, check_id, at, state,
latency_ms, detail`.

Acceptance (pytest, no network beyond 127.0.0.1)
1. TCP probe against a listening 127.0.0.1 socket -> up; against a closed port -> down.
2. HTTP probe against a local `http.server` thread: 200 -> up; expect_status 204 -> down
   ("HTTP 200"); keyword present -> up, absent -> down "keyword not found".
3. ICMP: monkeypatched `shutil.which` returning None -> unknown; mocked subprocess exit 0 with
   `time=1.23 ms` -> up, latency 1.23.
4. `run_check` state change up->down publishes exactly one event to a subscribed queue; a repeat
   with same state publishes none. `last_change_at` updates only on change.
5. `run_due` runs only due checks (fake `now`), skips disabled; `purge_old` deletes only old rows.
6. API: CRUD round-trip, every 422 rule above, 404s, `/run` returns a stored result, `/results`
   ordering + limit, `/canvases/{id}/status` aggregation; deleting a node cascades its checks.
7. App starts and stops with `GRIDHAVEN_CHECKS_ENABLED=true` without hanging (TestClient context).
8. `ruff check`, `ruff format --check`, `pytest` green; frontend untouched and still builds.
Commit title: `feat: status check engine with scheduler and history API`.
