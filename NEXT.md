# Batched agent metric writes and load test (34f3)

## Goal
Agent reports no longer insert their `AgentMetric` row in the request transaction. Rows go into an
in-process buffer that is written as one bulk insert per tick or when it fills up, and again on
shutdown. Add a 100-agent load test script that checks p95 latency and error rate, plus a smaller
pytest version that runs in CI. Backend only, so there is no UI work.

## Files
- NEW `backend/gridhaven/metric_buffer.py`
  - `class MetricBuffer(max_rows: int)` guarded by a `threading.Lock`.
  - `add(row: dict) -> bool` appends the row and returns True once `len >= max_rows`.
  - `pending_times(agent_id) -> set[datetime]` returns aware UTC times.
  - `flush(session) -> int` swaps the list out under the lock, then runs one
    `session.execute(insert(AgentMetric), rows)` and `session.commit()`. If that raises, it puts the rows
    back at the front (keeping at most `max_rows * 10`), re-raises, and returns the count written.
  - `__len__`.
  - Module helpers: `get_buffer()` (singleton built from settings), `reset_buffer()` for tests, and
    `flush_pending(session) -> int`. `flush_pending` is a no-op when the buffer is empty.
  - `async def flush_loop(settings)` runs `asyncio.to_thread` flush with its own `SessionLocal` every
    `agent_metric_flush_ms`. It logs exceptions and keeps going.
- `backend/gridhaven/config.py`: add `agent_metric_flush_ms: int = 1000` (0 means write-through, the
  current behaviour) and `agent_metric_batch_max: int = 500`.
- `backend/gridhaven/agents.py`
  - `record_report` and `_store_backlog` build the same column dict as today. When flush_ms > 0 they
    call `get_buffer().add(...)` instead of `session.add(AgentMetric(...))`. If `add` returns True,
    call `flush_pending(session)` straight away.
  - `_store_backlog` dedupe adds the buffered times as well: `seen |= get_buffer().pending_times(agent.id)`.
- Every reader of `AgentMetric` calls `flush_pending(session)` first:
  - `backend/gridhaven/api/agents.py`: the list, latest and history endpoints.
  - `backend/gridhaven/agent_rollups.py`: `rollup` and `purge`.
- `backend/gridhaven/main.py` lifespan
  - Start `flush_loop` whenever flush_ms > 0. This does not depend on `checks_enabled`.
  - On shutdown, cancel the loop, then run a final synchronous flush in a fresh session before the
    lifespan returns.
- `backend/tests/conftest.py`: set `GRIDHAVEN_AGENT_METRIC_FLUSH_MS=0` in `_env` so existing tests
  keep their write-through behaviour. Call `reset_buffer()` in the same fixture.
- NEW `backend/tests/test_metric_buffer.py` (see the criteria below).
- NEW `scripts/loadtest-agents.py`. It is a Python 3.11 script that uses only the stdlib, `httpx` and
  `asyncio`.
  - Args: `--url` (default `http://127.0.0.1:8080`), `--password` (or env `GRIDHAVEN_LOADTEST_PASSWORD`),
    `--agents 100`, `--reports 10`, `--interval 1.0`, `--p95-ms 500`, `--max-error-rate 0.01`.
  - Setup:
    - Call `POST /api/auth/login`. If `/api/auth/status` reports no admin, call `/api/auth/setup` first.
    - Create N tokens with `POST /api/agent-tokens`.
    - Enrol each one with `POST /api/agent/enroll`, using uid `load-<i:04d>-0000` and name `load-<i>`.
  - Run: each agent sends `--reports` reports to `/api/agent/report`, sleeping `interval` seconds plus
    random 0..0.2 s between them.
    - A 429 is counted separately as `throttled` and honours `Retry-After`, capped at 2 s.
    - Any other non-2xx response or exception counts as an error.
  - Output: one JSON line `{agents, requests, ok, throttled, errors, error_rate, p50_ms, p95_ms, max_ms}`.
  - Exit code: 1 if p95 > `--p95-ms` or error_rate > `--max-error-rate`, otherwise 0.
  - Make the core `async def run(base_url, ..., transport=None) -> dict` importable so pytest can drive
    it through `httpx.ASGITransport`.
- `docs/configuration.md`: add rows for both new variables. `docs/agent.md`: add a short "Load
  testing" section with the command, and note that metrics show up within one flush tick.
  `docs/api.md`: add one sentence to the report bullet saying the same thing.
- `Makefile`: add a `loadtest` target that runs the script against `$(URL)`.

## Acceptance criteria (pytest unless noted)
1. With flush_ms=1000, a single report leaves 0 `agent_metrics` rows in the DB until
   `flush_pending` runs, and then exactly 1. `GET /api/agents/{id}` (or the latest-metrics endpoint)
   returns the sample without an explicit flush, because readers flush first.
2. 30 rows are added with batch_max=10. Rows are written at 10, 20 and 30 without a timer, and every
   flush issues a single INSERT statement. Check this by counting `before_cursor_execute` events.
3. A backlog replay of a time that is still only in the buffer is not stored twice.
4. A flush that fails (session that raises) keeps the rows, and the next flush writes them.
5. Shutdown flush: entering and exiting `TestClient(create_app())` with flush_ms=60000 after one
   report leaves the row in the DB.
6. CI-sized load test: `run()` drives the app through `ASGITransport` with 20 agents and 3 reports,
   interval 0. Expect 0 errors, `ok + throttled == 60`, and an `agent_metrics` row count equal to
   `ok` after flush. The test imports the script with `importlib` from its path.
7. `ruff check .`, `ruff format --check .` and `pytest` all pass in `backend/`. `python
   scripts/loadtest-agents.py --help` exits 0. The existing agent, rollup and ingest tests pass unchanged.
