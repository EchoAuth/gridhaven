# Fleet ingest pacing (34f1)

## Goal
Stop a large fleet from reporting in lockstep and protect the server from bursts: the server
jitters the `next_in_s` it returns to each agent, and a global token bucket caps total
`POST /api/agent/report` throughput across all tokens. Backend only, no UI. The agent already
honours `next_in_s` and `Retry-After` on 429 (`agent/src/agent.ts`), so no agent changes.

## Files
- NEW `backend/gridhaven/agent_ingest.py`
  - `jittered_interval(interval_s: int, pct: int, rng: random.Random | None = None) -> int`:
    uniform in `[interval_s*(1-pct/100), interval_s*(1+pct/100)]`, rounded, never below 5.
    `pct <= 0` returns `interval_s` unchanged. `pct` clamped to 0..50.
  - `class IngestLimiter(rate_per_s: float, burst: int, clock=time.monotonic)`: thread-safe
    token bucket (`threading.Lock`). `take() -> float | None` returns None when a token was taken,
    else seconds until one is available. `rate_per_s <= 0` means unlimited (always None).
    `reset()` refills the bucket.
  - module-level `get_limiter()` built lazily from settings; `reset_limiter()` drops it (tests).
- `backend/gridhaven/config.py`: add `agent_ingest_per_s: float = 50`,
  `agent_ingest_burst: int = 100`, `agent_jitter_pct: int = 10`.
- `backend/gridhaven/api/agent.py` (`report()`):
  - after the per-token check and before reading the body, call `get_limiter().take()`; when it
    returns a wait, raise 429 `detail="Server busy"` with `Retry-After` =
    `ceil(wait) + random.randint(0, 2)`, minimum 1 (integer seconds string).
  - return `ReportOut(next_in_s=jittered_interval(agent.interval_s, settings.agent_jitter_pct))`.
  - `reset_rate_limits()` also calls `reset_limiter()`.
  - `/enroll` and `/enroll-key` are NOT capped by the global limiter.
- `.env.example`: `GRIDHAVEN_AGENT_INGEST_PER_S=50`, `GRIDHAVEN_AGENT_INGEST_BURST=100`,
  `GRIDHAVEN_AGENT_JITTER_PCT=10`.
- `docs/configuration.md`: three rows next to `GRIDHAVEN_AGENT_RATE_PER_MIN` (0 = unlimited for
  ingest rate; jitter clamped 0..50).
- `docs/api.md` report bullet: `next_in_s` is the agent interval jittered by
  `GRIDHAVEN_AGENT_JITTER_PCT` (min 5); 429 `Server busy` with `Retry-After` when the global cap
  is reached.
- `docs/agent.md`: one short paragraph "Large fleets" describing jitter and the global cap.
- NEW `backend/tests/test_agent_ingest.py`.

## Offline detection
`sweep_offline` stays at 3 missed intervals of `agent.interval_s`. Jitter max 50% keeps a
healthy agent well inside that; add a test asserting an agent reporting at `interval*1.5`
spacing is never flipped down.

## Acceptance criteria (pytest, no network, use the existing agent fixtures from
`tests/test_agents.py`; override settings via the existing pattern with `get_settings.cache_clear()`)
1. `jittered_interval(30, 0) == 30`; with `pct=10` and a seeded `Random`, 500 calls all lie in
   27..33 and produce at least 3 distinct values; `jittered_interval(5, 50)` is always >= 5;
   `pct=90` behaves as 50.
2. `IngestLimiter(rate_per_s=2, burst=3, clock=fake)`: 3 takes succeed, the 4th returns a wait
   of about 0.5 s; advancing the fake clock 0.5 s allows one more. `rate_per_s=0` never limits.
3. With `agent_ingest_per_s=1`, `agent_ingest_burst=2` and two enrolled agents, the third
   report across both tokens gets 429 `Server busy` with an integer `Retry-After` >= 1, and no
   metric row is written for it.
4. With the default settings a report returns 202 and `next_in_s` within
   `interval_s +/- 10%`; with `agent_jitter_pct=0` it equals `interval_s`.
5. Enrolment is not blocked when the global bucket is empty.
6. Existing per-token 429 behaviour and all existing agent tests still pass.
7. `ruff check`, `ruff format --check`, full `pytest`, and frontend/agent CI jobs stay green.

## Out of scope
Rollups/downsampling (34f2), batched writes and the 100-agent load test (34f3), any UI.
