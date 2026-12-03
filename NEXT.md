# 34h3 Staged agent rollout

## Goal
Let the admin offer self-updates (34h2) to only a percentage of agents. Each agent falls into a
fixed bucket 0..99 derived from its `agent_uid`; an update is offered only when `bucket < rollout_pct`.
Raising the percentage widens the same set (no reshuffle). Default 100 keeps today's behaviour.

## Backend
- `backend/gridhaven/config.py`: add `agent_rollout_pct: int = 100` (env `GRIDHAVEN_AGENT_ROLLOUT_PCT`,
  clamp/validate 0..100). Add it to `docs/configuration.md` (docs consistency test requires it).
- `backend/gridhaven/agent_release.py`:
  - `ROLLOUT_KEY = "agent.rollout_pct"` (row in existing `Setting` table, `value_json` int).
  - `rollout_bucket(agent_uid: str) -> int`: `int(sha256(agent_uid.encode()).hexdigest()[:8], 16) % 100`.
  - `rollout_pct(session) -> tuple[int, Literal["setting","env"]]`: setting row if it holds an int
    0..100, else `get_settings().agent_rollout_pct` with source `"env"`.
  - `update_offer(version, self_update, agent_uid, pct)`: unchanged checks, plus return `None`
    when `rollout_bucket(agent_uid) >= pct`. pct 0 = nobody, 100 = everybody.
- `backend/gridhaven/api/agent.py` report: pass `agent.agent_uid` and `rollout_pct(session)[0]`.
  `latest_version` in the response stays unchanged (Outdated badges are not affected by rollout).
- `backend/gridhaven/api/agent_release.py`:
  - `GET /api/agent-release` adds `rollout_pct: int`, `rollout_source: "setting"|"env"`,
    `eligible: int` (outdated agents whose bucket < pct).
  - `PUT /api/agent-release/rollout` body `{"rollout_pct": int}` (0..100, else 422) upserts the
    setting, returns the same `AgentReleaseOut`. Session or API token, like the GET.
- `backend/tests/test_agent_rollout.py` (pytest):
  1. bucket is deterministic and in 0..99; across 1000 random uids, pct=30 selects 25%..35%.
  2. monotonic: any uid offered at pct=20 is also offered at pct=50.
  3. report with `self_update: true` from an outdated agent: offer present at 100, absent at 0,
     and follows the bucket at an intermediate pct (pick uids with known buckets).
  4. GET defaults to env value with `rollout_source="env"`; PUT 40 -> GET shows 40/"setting";
     PUT 101 and -1 -> 422; `eligible` counts correctly with 3 seeded agents.
  5. unauthenticated PUT -> 401.
- Docs: `docs/api.md` (extend the agent-release line, add the PUT), `docs/agent.md` "Staged rollout"
  paragraph (bucket from agent_uid, widening is stable, 0 pauses updates).

## Frontend
- `frontend/src/api/types.ts`: extend `AgentRelease` with `rollout_pct`, `rollout_source`, `eligible`.
- `frontend/src/api/client.ts`: `setAgentRollout(pct: number) => request<AgentRelease>("PUT", "/agent-release/rollout", {rollout_pct: pct})`.
- `frontend/src/settings/AgentRollout.tsx` (new) rendered in `AgentsSection.tsx` directly under
  the "Latest agent version" line; styles in `frontend/src/agents/agents.css` or `settings` css.
  Screen: label "Staged rollout", numeric input (0..100, step 1, `%` suffix, tabular numerals),
  preset chips 10 / 25 / 50 / 100, explicit Save button (disabled until changed or while saving),
  helper line "Offered to {eligible} of {outdated} outdated agents" and, when source is env,
  "Default from GRIDHAVEN_AGENT_ROLLOUT_PCT". At 0 show "Updates paused".
  States: loading (skeleton the same height as the row, `aria-busy`), error on load (inline message
  + Retry), save error (`role="alert"` under the row, value kept), invalid input (inline message,
  Save disabled), saved (updates counts from the PUT response, no toast).
- Taste-skill (design-taste-frontend) rules: reuse existing tokens and button/chip classes, no new
  colours; 4/8 spacing rhythm; one primary action (Save) per row; visible focus rings; input has a
  real `<label>`; presets are buttons with `aria-pressed`; fits at 390 px without horizontal scroll;
  no layout shift between loading and ready.
- `frontend/src/settings/AgentRollout.test.tsx` (vitest): renders value and counts; preset click
  enables Save and PUTs the value; 150 shows error and disables Save; load error shows Retry;
  save error keeps the typed value; env source hint shown.
  Update `AgentsSection.test.tsx` mocks for the new fields.

## Acceptance
- `cd backend && ruff check . && ruff format --check . && pytest` green.
- `cd frontend && npm run lint && npm run typecheck && npm test && npm run build` green.
- `cd agent && npm test` still green (agent unchanged).
- Manual: PUT 0 then report from an outdated self-update agent returns `update: null`.
