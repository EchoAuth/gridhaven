# Agent backend (34a)

Goal: server side of the remote node agent. Admin creates agent tokens; an agent enrolls and
reports metrics over HTTPS; the host appears as a node in an "External" zone and goes down
after 3 missed intervals. Backend only (plus two tiny type fixes in the frontend). No UI screens.

## Files
- `backend/gridhaven/models/agent.py` (new, export from `models/__init__.py`):
  - `AgentToken`: id, name(80), token_hash(64, unique), prefix(8), canvas_id FK nullable,
    tags JSON list, revoked bool, last_used_at, created_at. Hash via `auth.hash_secret`.
  - `Agent`: id, token_id FK unique (CASCADE), agent_uid(64), name(120), hostname, os, kernel,
    version(32), interval_s int default 30, node_id FK nodes (SET NULL), check_id FK checks
    (SET NULL), last_seen_at, last_report_json JSON, created_at.
  - `AgentMetric`: id, agent_id FK (CASCADE), at (indexed with agent_id), cpu_pct, load1, mem_pct,
    swap_pct (floats, nullable), uptime_s int, net_rx_bps, net_tx_bps, disks_json JSON
    (`[{mount, used_bytes, total_bytes}]`), public_ip(64).
- `backend/gridhaven/models/check.py`: add `CheckKind.agent = "agent"` (heartbeat, never probed).
- `backend/gridhaven/migrations/versions/0023_agents.py` (revises 0022): the three tables.
- `backend/gridhaven/agents.py` (new): `ensure_node(session, agent)` (first canvas by id unless
  token.canvas_id; zone "External" created if missing; Node type `server`, label = agent name,
  hostname, `meta_json={"agent": true, "agent_uid": ..., "tags": token.tags}`; plus one Check
  kind `agent`, target `agent:<uid>`, interval_s = agent interval), `record_report(...)`,
  `sweep_offline(session, now)`, `purge_metrics(session, now, days)`.
  Heartbeat state goes through `checks.scheduler._record` with a `ProbeResult` so node events,
  SSE, and per-service alerts work unchanged: report => `up` result; sweep => `down` result
  (detail "no report for N s") once `now - last_seen_at > 3 * interval_s` and state is not down.
- `backend/gridhaven/checks/scheduler.py`: `run_due` skips `CheckKind.agent`; loop calls
  `sweep_offline` each tick and `purge_metrics` with the purge pass.
- `backend/gridhaven/schemas/check.py`: create/update reject `kind=agent` with 422.
- `backend/gridhaven/config.py`: `agent_metrics_days: int = 30`, `agent_rate_per_min: int = 12`;
  add both to `.env.example` and `docs/configuration.md`.
- `backend/gridhaven/api/agent_tokens.py` (session/UserDep, on `protected`):
  `GET /api/agent-tokens`, `POST /api/agent-tokens` {name, canvas_id?, tags?: string[]} -> 201
  with `token` shown once (prefix `gha_`, via `new_secret`), `DELETE /api/agent-tokens/{id}` revoke.
  List rows: id, name, prefix, tags, canvas_id, created_at, last_used_at, agent (null or
  {id, name, hostname, version, last_seen_at, node_id, online}).
- `backend/gridhaven/api/agent.py` (mounted on `api`, NOT `protected`; own dependency reading
  `Authorization: Bearer gha_...`, 401 if missing/revoked/unknown):
  - `POST /api/agent/enroll` {agent_uid (8..64 [A-Za-z0-9-]), name?, hostname, os, kernel,
    version, interval_s (10..3600)} -> 200 {agent_id, node_id, interval_s, server_time}.
    Idempotent for the same uid; a different uid on an already-enrolled token -> 409.
  - `POST /api/agent/report` {agent_uid, sent_at, version, uptime_s, cpu_pct, load1, mem_pct,
    swap_pct, disks[], net_rx_bps, net_tx_bps, public_ip?} -> 202 {next_in_s}. Not enrolled or uid
    mismatch -> 409. Body > 64 KiB -> 413. Uses server time for `at` (clock skew tolerated;
    `sent_at` stored in last_report_json only).
  - Rate limit: in-memory per-token sliding window of `agent_rate_per_min`; excess -> 429 with
    `Retry-After`. Module-level dict, reset helper for tests.
- `backend/gridhaven/main.py`: include both routers; add `agents` OpenAPI tag.
- `frontend/src/api/types.ts`: `CheckKind` gains `"agent"`; add label "Agent heartbeat" wherever a
  `Record<CheckKind, ...>` exists (e.g. `checks/ChecksSection.tsx`) so typecheck passes.
- `backend/tests/test_agents.py` (new), `docs/api.md` section "Agents".

## Acceptance (pytest unless noted)
1. Create token -> secret returned once, only hash stored; list never contains the secret.
2. Agent token on `GET /api/canvases` -> 401; API/session token on `/api/agent/report` -> 401.
3. Enroll creates exactly one node in zone "External" plus one `agent` check; re-enroll same uid
   returns the same node_id; other uid -> 409; revoked token -> 401.
4. Report stores an `AgentMetric`, sets `last_seen_at`, check result `up`.
5. `sweep_offline` with now = last_seen + 3*interval + 1 s records `down` once (second sweep no
   new row) and writes a node event; next report flips back to `up`.
6. 13th report within a minute -> 429 with Retry-After (rate 12).
7. `purge_metrics` drops rows older than `agent_metrics_days`; `run_due` never probes agent checks.
8. `POST /api/checks` with kind `agent` -> 422.
9. `ruff check`, `ruff format --check`, `pytest`, frontend lint/typecheck/vitest/build all green.
