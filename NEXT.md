# Agent remote service checks (34d3)

## Goal
The node agent probes TCP ports and HTTP(S) URLs set in `GRIDHAVEN_CHECKS` and sends the results in each
report. The server upserts each one as a normal `tcp`/`http` check on the agent's node. That gives it results
history, Services page rows, the SSE state, and alerts through `_record`. The scheduler never probes these
checks itself.

## Agent (`agent/`)
- `src/config.ts`: add `checks: RemoteCheck[]` to `Config`, the `--checks` flag mapped to `GRIDHAVEN_CHECKS`, and `parseChecks()`.
  Entries are separated by `;` and whitespace around them is trimmed. Allowed forms:
  - `tcp://host:port` (host may be `[v6]`; the port is required, 1..65535)
  - `http(s)://url` with optional suffixes `|status=NNN` (100..599) and `|keyword=text` (1..255 chars)
  - at most 20 entries; an invalid one throws `ConfigError("GRIDHAVEN_CHECKS: invalid entry \"...\"")`
  - `key` is the canonical entry text (lower-case scheme, trimmed, max 300 chars), and duplicates are removed
  - `RemoteCheck = { key; kind: "tcp"|"http"; target; port?; expect_status?; keyword? }`, where `target` is the host for tcp and the full URL for http
- New `src/extras/checks.ts`: `runChecks(checks, io?)` probes every check concurrently with a 5 s timeout each.
  - TCP uses `net.connect`. HTTP uses global `fetch` with `redirect: "manual"`, reads at most 64 KiB of the body, and up = status matches (`expect_status`, else 200..399) and, if set, the keyword is in the body.
  - Returns `{ key, kind, target, port?, expect_status?, keyword?, state: "up"|"down", latency_ms: number|null, detail: string(<=200) }[]`
  - `io` lets tests inject `connect` and `fetch`. No other dependencies, Node built-ins only.
- `src/extras/index.ts`: add the `checks` job to `Extras`/`ExtraFields`, so the report gets `checks: [...]` when it is configured.
  The field is omitted when nothing is configured. A thrown error goes through `onError("checks", e)`.
- `doctor` lists the configured checks (no probing needed).
- Tests: `tests/config.test.ts` (valid, invalid, limit, dedupe), `tests/extras.checks.test.ts` (tcp up/down/timeout, http status, keyword miss, body cap, redirect counts as up when 3xx).

## Backend (`backend/gridhaven/`)
- `models/check.py`: add `source: Mapped[str]` (String(8), default `"server"`, values `server|agent`) and `remote_key: Mapped[str|None]` (String(300)).
- Migration `migrations/versions/0025_agent_remote_checks.py`: add both columns (server_default `'server'`) and a unique index on `(node_id, remote_key)`.
- `api/agent.py`: `RemoteCheckIn` (fields as above, `extra="ignore"`, `state: Literal["up","down"]`), `ReportIn.checks: list[RemoteCheckIn] | None = Field(default=None, max_length=20)`. Add `"checks"` to `EXTRA_KEYS`.
- New `agents_checks.py: sync_remote_checks(session, agent, node_id, items, now)` is called from `record_report` after extras, inside its own try/rollback, and never raises.
  - For each item, find the check by `(node_id, remote_key=key)` or create it (`source="agent"`, `kind`, `target`, `port`, `expect_status`, `keyword`, `interval_s=agent.interval_s`, `timeout_s=5`).
  - Update changed probe fields, then call `checks.scheduler._record(session, check, ProbeResult(state, latency_ms, detail), now)` so history, events and alerts all run. Skip disabled checks.
  - When `checks` is present in the report (even `[]`), delete the `source="agent"` checks on this node whose key was not sent. When the field is absent, leave them alone.
- `checks/scheduler.py` `run_due`: also exclude `Check.source == "agent"`.
- `agents.py` `sweep_offline`: when an agent goes silent, record `unknown` with detail `agent offline` on its `source="agent"` checks (only once, skip those already unknown).
- `schemas/check.py`: `CheckRead` gets `source: str` and `remote_key: str | None`. `api/checks.py`: for `source=="agent"`, apply the same rules as the heartbeat. PATCH only accepts alert fields and `enabled`, otherwise 422. Run now returns 422 `"agent checks are run by the agent"`.
- Tests: `tests/test_agent_checks.py` covers:
  - a report creates checks and results
  - a second report adds a history row with no duplicate check
  - a state change publishes the event and fires an alert when alerting is enabled (reuse the alert engine fixtures)
  - `checks: []` prunes; an absent field keeps
  - the scheduler skips agent checks
  - the PATCH/run-now 422s
  - the offline sweep marks them unknown
  - a malformed item gives 422 and an oversized list (21) gives 422

## Frontend (`frontend/src/`)
- `api/types.ts`: add `source: "server" | "agent"` and `remote_key: string | null` to the check type.
- `checks/ChecksSection.tsx`:
  - Rows with `source === "agent"` show a small "via agent" chip.
  - Hide "Run now" and open the editor with only the alert section and the enabled switch, using the same pattern as heartbeat checks if one exists.
  - Delete stays, with helper text: "Will come back on the next report unless removed from GRIDHAVEN_CHECKS".
  - Taste rules: no new colours (use the existing chip tokens), text label not just an icon, focus ring on all controls.
- Vitest: the chip renders, and Run now is hidden for agent checks.

## Docs
- `docs/api.md`: the report `checks` field. `docs/configuration.md` (agent section): `GRIDHAVEN_CHECKS` syntax with 2 examples.

## Acceptance criteria
1. `cd agent && npm run lint && npm run typecheck && npm test && npm run build` all pass.
2. `cd backend && ruff check . && ruff format --check . && pytest -q` all pass, and `alembic upgrade head` works on a fresh DB.
3. `cd frontend && npm run lint && npm run typecheck && npm test && npm run build` all pass.
4. A report with 2 checks (one up, one down) creates 2 checks on the agent node, visible in `GET /api/checks`, with `source:"agent"` and one result each.
5. The scheduler never probes an agent check (asserted by a test with a mocked `run_probe`).
6. Commit: `feat: Agent remote service checks (34d3)`.
