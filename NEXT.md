# Agent version announcement and outdated badge (34h1)

## Goal
The server knows the latest agent version, tells agents in every report response, and the UI marks agents
running an older version as "Outdated". No self-update yet (34h2), no rollout (34h3).

## Files
- `agent/scripts/package.mjs`: also write `dist/version.json` = `{"version": pkg.version, "sha256": hex}`.
- `backend/gridhaven/agent_release.py` (new): `latest_release() -> AgentRelease | None` with fields
  `version: str`, `sha256: str | None`. Source order: env `GRIDHAVEN_AGENT_LATEST_VERSION` (sha256 None
  unless version.json matches that version), else `<agent_dist_dir>/version.json`, else None. Cache by file
  mtime. `is_outdated(version: str, latest: str | None) -> bool`: compare numeric `major.minor.patch`
  (strip leading `v`, ignore `-prerelease`/`+build` suffix); False when either side empty or unparsable.
- `backend/gridhaven/config.py`: `agent_latest_version: str | None = None`.
- `backend/gridhaven/api/agent.py`: `ReportOut` gains `latest_version: str | None = None`; also on the
  enroll responses if they share a model (do not break existing fields).
- `backend/gridhaven/api/agent_tokens.py`: `AgentSummary.outdated: bool = False`, set in `summary_of`.
- `backend/gridhaven/api/agent_release.py` (new router, session/token auth like other `/api` routes):
  `GET /api/agent-release` -> `{"latest_version": str|null, "sha256": str|null, "outdated": int, "total": int}`.
  Register in `main.py`, OpenAPI tag `agents`.
- `backend/gridhaven/schemas/fleet.py` + `api/fleet.py`: `FleetCounters.outdated: int = 0`.
- `backend/tests/test_agent_release.py` (new).
- `frontend/src/api/types.ts` + client: `outdated` on agent summary/fleet row, `FleetCounters.outdated`,
  `AgentRelease` type, `api.agentRelease()`.
- `frontend/src/pages/Fleet.tsx`: version cell shows a small "Outdated" chip after the version when
  `outdated`; new counter "Outdated agents" (no filter action needed, `apply` may be null or a client-side
  `outdated=1` filter param if trivial).
- `frontend/src/settings/AgentsSection.tsx`: line "Latest agent version: X" above the list (or "Unknown"
  when null), and the same Outdated chip in the version cell.
- `docs/agent.md` + `docs/configuration.md`: `GRIDHAVEN_AGENT_LATEST_VERSION`, how outdated is decided.
- `docs/api.md`: `GET /api/agent-release`, `latest_version` in report response.

## API shapes
- `POST /api/agent/report` -> `{"next_in_s": 30, "latest_version": "0.2.0"}`
- `GET /api/agent-release` -> `{"latest_version":"0.2.0","sha256":"ab..","outdated":2,"total":5}`
- `GET /api/fleet` -> `counters.outdated`, `rows[].outdated`

## Acceptance criteria
1. `npm run build` in `agent/` produces `dist/version.json` whose version equals package.json and sha256
   equals the `.sha256` file.
2. pytest: `is_outdated` table (0.1.0<0.2.0 True, 0.10.0 vs 0.9.0 False, equal False, "v0.1.0" parsed,
   "0.2.0-rc1" vs "0.2.0" False, "" False, "garbage" False).
3. pytest: with a tmp `agent_dist_dir` holding version.json 0.2.0, a report from an agent with version 0.1.0
   returns `latest_version == "0.2.0"`; `/api/agents`-style summary and `/api/fleet` row show
   `outdated: true`; fleet `counters.outdated == 1`; `/api/agent-release` returns counts.
4. pytest: env override beats the file; with no file and no env, `latest_version` is null and nobody is
   outdated; `/api/agent-release` requires auth (401 without session).
5. vitest: Fleet shows "Outdated" chip only on outdated rows and the "Outdated agents" counter value;
   AgentsSection shows "Latest agent version: 0.2.0" and the chip; "Unknown" when null.
6. All gates green: backend `ruff check`, `ruff format --check`, `pytest`; frontend lint, typecheck,
   vitest, build; agent lint, typecheck, vitest, build.

## UI notes (taste-skill rules)
- Screens: Monitor > Fleet table, Settings > Agents section. No new screen.
- Chip: existing chip/badge token styles, warn tone, text "Outdated" (non-colour cue, not colour alone),
  `title` with "Latest is X". Tabular numerals for counter. Works at 390 px (chip wraps under version).
- States: release endpoint loading shows "Latest agent version: ..." skeleton text; error leaves the line
  out silently (list still renders); empty agent list unchanged.
