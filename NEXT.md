# Node agent reliability (34c2)

## Goal
Make `agent/` survive outages and bad clocks: bounded on-disk offline buffer replayed in batches,
exponential backoff with jitter honouring `Retry-After`, clock-skew correction, graceful shutdown,
self-reported errors, and a `doctor` command. Small backend change so replayed samples land at their
real time. Still zero runtime deps (Node 22 built-ins only), single esbuild bundle.

## Files
- `agent/src/buffer.ts` (new): `class OfflineBuffer(dir, maxItems=2880, maxBytes=2 MiB)` stored as
  `<stateDir>/buffer.jsonl`; `push(sample)`, `peek(n)`, `drop(n)`, `size()`; drops oldest when over
  either cap; atomic rewrite (tmp + rename, mode 0600); corrupt lines skipped and counted, not fatal.
- `agent/src/backoff.ts` (new): `nextDelayMs(attempt, {baseMs=5000, maxMs=300000, rand})` = full
  jitter `rand()*min(max, base*2^attempt)`, min 1000; `retryAfterMs(header, nowMs)` parses seconds or
  HTTP-date, capped at 3600 s. Pure functions.
- `agent/src/clock.ts` (new): `ClockSkew` keeps `offsetMs` (server minus local) from enrol
  `server_time` and each response `Date` header (median of last 5); `now()` returns corrected Date;
  `skewWarning()` returns text when |offset| > 30 s.
- `agent/src/client.ts`: `HttpError` gets `retryAfter?: string`; responses expose `date` header to a
  callback (`onServerDate`); `ReportBody` gains `backlog?: BacklogSample[]` (max 50, each = metrics +
  `sent_at`) and `errors?: string[]` (max 10, each <= 200 chars). Add `ping(): GET /api/health`.
- `agent/src/agent.ts`: on report failure (network, 5xx, 429) push the sample to the buffer, sleep
  `retryAfterMs` or `nextDelayMs(attempt)`; on success reset attempt and send up to 50 buffered samples
  as `backlog` in the next report, `drop()` only after a 2xx. 401 still exits 2; 413 halves the batch.
  `sent_at` uses `ClockSkew.now()`. Keep a ring of the last 10 error strings (enrol, report, collector,
  buffer) and send them in `errors`, cleared after a 2xx. Accept an `AbortSignal`; when aborted, stop
  sleeping, finish the in-flight request (max 5 s), persist buffer and state, return 0.
- `agent/src/doctor.ts` (new) + `cli.ts`: `gridhaven-agent doctor` prints one line per check with
  `ok`/`warn`/`fail`: config loads, URL is https (warn on http except localhost), `/api/health`
  reachable (latency ms), clock skew vs `Date` header (warn > 30 s, fail > 300 s), token/key present,
  state dir writable, buffer size. Never prints secrets (show `gha_****` + last 4). Exit 0 if no fail, else 1.
- `cli.ts`: SIGTERM/SIGINT wire an `AbortController`; second signal exits 130 immediately. HELP lists `doctor`.
- `backend/gridhaven/api/agent.py`: `ReportIn` adds `backlog: list[BacklogIn] = Field(default=[], max_length=50)`
  and `errors: list[str] = Field(default=[], max_length=10)` (each max 200). Same rate slot (one request).
- `backend/gridhaven/agents.py`: `record_report` stores each backlog sample as an `AgentMetric` at
  `sent_at` clamped to `[now - agent_metrics_days, now]`, skipping exact `at` duplicates for that agent;
  backlog does not touch heartbeat/last_seen. `errors` kept in `last_report_json`.
- `backend/gridhaven/schemas/agents.py` + `api/agents.py`: `AgentOverview.errors: list[str]` from last report.
- Tests: `agent/tests/{buffer,backoff,clock,doctor}.test.ts`, extend `agent.test.ts`;
  `backend/tests/test_agents.py` cases for backlog and errors. Update `docs/api.md` agent section.

## Acceptance criteria
1. `cd agent && npm run lint && npm run typecheck && npm test && npm run build` pass; bundle has no
   `require` of non-builtin modules.
2. Buffer test: pushing 3000 samples keeps 2880 newest; byte cap enforced; corrupt line skipped;
   file mode 0600; survives a new `OfflineBuffer` instance on the same dir.
3. Backoff test with fixed `rand`: delays grow then cap at 300 s; `Retry-After: 7` and an HTTP-date both honoured.
4. Agent test: 3 failed reports buffer 3 samples; next success sends them in `backlog` and empties the
   buffer; a failure during replay keeps them; 429 with `Retry-After: 20` sleeps 20000 ms.
5. Clock test: server 120 s ahead gives `sent_at` within 1 s of server time and a skew warning.
6. Abort test: aborting during sleep resolves `runAgent` to 0 and the buffer file is persisted.
7. Errors test: a collector throw appears in the next report's `errors`, cleared after success.
8. Doctor test (mocked fetch): healthy -> exit 0; unreachable -> `fail` + exit 1; output never contains the full token.
9. pytest: backlog of 3 samples creates 3 metrics at their `sent_at`; a sample older than retention is
   clamped; future `sent_at` clamped to now; backlog of 51 -> 422; `errors` visible in `GET /api/agents`.
   `ruff check`, `ruff format --check`, full `pytest` green.
10. Manual: `node dist/gridhaven-agent.mjs doctor --url http://127.0.0.1:1 --token gha_x` prints a fail line and exits 1.

No UI work in this milestone.
