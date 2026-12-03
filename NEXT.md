# Agents settings UI (34b2)

## Goal
Settings > Agents section for managing node agents: list of agents/tokens, Add agent dialog (per-host
`gha_` token with one-liner and env file, secret shown once), enrolment keys (`ghk_`) create/revoke,
rename agent, rotate and revoke token. Frontend only; backend from 34a/34b1 is complete. Read
`frontend/src/settings/TokensSection.tsx`, `CopyField.tsx`, `settings.css` first and follow their patterns.

## Backend endpoints to use (all exist, session auth)
- `GET /api/agent-tokens` -> `AgentTokenOut[]` {id, name, prefix, tags, canvas_id, enrolment_key_id,
  created_at, last_used_at, agent: AgentSummary|null}; `AgentSummary` {id, name, hostname, version,
  last_seen_at, node_id, online, machine_id}
- `POST /api/agent-tokens` {name, canvas_id?, tags[]} -> 201 `AgentTokenCreated` (= Out + `token`)
- `DELETE /api/agent-tokens/{id}` -> 204; `POST /api/agent-tokens/{id}/rotate` -> `AgentTokenCreated`
- `PATCH /api/agents/{agent_id}` {name} -> `AgentSummary`; 409 "Name already used", 422 blank
- `GET /api/enrolment-keys` -> `EnrolmentKeyOut[]` {id, name, prefix, canvas_id, tags, expires_at,
  max_uses, uses, created_at, last_used_at, usable}
- `POST /api/enrolment-keys` {name, canvas_id?, tags[], expires_at? (ISO, future), max_uses? 1..10000}
  -> 201 `EnrolmentKeyCreated` (= Out + `key`); `DELETE /api/enrolment-keys/{id}` -> 204

## Files
- `frontend/src/api/types.ts`: add `AgentSummary`, `AgentToken`, `AgentTokenCreated`, `EnrolmentKey`,
  `EnrolmentKeyCreated` matching the shapes above exactly.
- `frontend/src/api/client.ts`: `api.agentTokens.{list, create, revoke, rotate}`, `api.agents.rename(id, name)`,
  `api.enrolmentKeys.{list, create, revoke}`. Add cases to `client.test.ts` (method, path, body).
- `frontend/src/settings/agentInstall.ts` (pure): `installCommand(origin, {token?|key?, name?, tags})`
  -> `curl -fsSL <origin>/agent/install.sh | sh -s -- --url <origin> --token <gha_..>` (or `--key <ghk_..>`)
  `--name <name>` (placeholder `<name>` when empty, i.e. the literal `--name vps-1` style hint) and
  `--tags a,b` only when tags non-empty; `envFile(origin, token)` -> `GRIDHAVEN_URL=...\nGRIDHAVEN_AGENT_TOKEN=...\n`.
  Values shell-quoted with single quotes if they contain anything outside `[A-Za-z0-9._,:/-]`.
  Note: the installer at `/agent/install.sh` is delivered in 34e; do not create it now.
- `frontend/src/settings/agentInstall.test.ts`: quoting, tags omitted, key vs token, env file.
- `frontend/src/settings/AgentsSection.tsx` + `AgentsSection.test.tsx`; `AddAgentDialog.tsx`;
  `EnrolmentKeysPanel.tsx` (may live inside AgentsSection if under ~250 lines each).
- `frontend/src/pages/Settings.tsx`: render `<AgentsSection />` full-width below the two columns.
- `frontend/src/settings/settings.css`: styles using existing tokens only.
- `docs/pages.md`: Settings section gains an "Agents" paragraph.

## Screen: Settings > Agents (panel `settings__panel`, h2 "Agents", `aria-labelledby`)
- Table rows: status (shape + text "Online"/"Offline"/"Never connected", never colour-only), name,
  hostname, version (tabular numerals), last seen (relative, `title` absolute; reuse `settings/format.ts`),
  tags as chips, token prefix `gha_xxxxxxxx…`. Row actions: Rename (inline input, Enter saves, Esc cancels,
  only when `agent` exists), Rotate token (confirm, then show-once callout with new one-liner/env),
  Revoke (confirm naming the agent). At 390 px rows stack as cards, actions in a row.
- "Add agent" button opens a modal dialog (`role="dialog"`, `aria-modal`, focus trap, Esc closes,
  focus returns to button): fields name (required, 1..80), canvas select (optional, from `api.canvases`),
  tags (comma separated). On create: dialog switches to show-once view with two `CopyField`s
  (one-liner, env file) and the text "This secret is shown once." plus Done.
- Enrolment keys subsection (h3): list name, prefix, uses `n / max` or `n / unlimited`, expiry, an
  "Expired"/"Used up" label when `!usable`; create form (name, canvas, tags, expiry date optional,
  max uses optional) -> show-once callout with fleet one-liner using `--key` and `--name vps-1`
  placeholder; Revoke with confirm.
- States: loading (skeleton rows, no spinner-only), empty ("No agents yet. Add one to report from a VPS
  or any host outside the lab." with Add agent button), error (`role="alert"` message + Retry),
  per-action errors inline (409 rename shows "Name already used").

## Taste-skill rules
Dense tool-like table, tabular numerals for version/uses/times, 4/8 px spacing, single accent for the
primary action only, status never colour-only, no emoji, no gradients/glass, AA contrast in all 7 themes,
visible focus rings, responsive to 390 px, no layout shift when callouts appear.

## Acceptance criteria
1. `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` pass; backend tests untouched and green.
2. Vitest: list renders online/offline/never rows with text labels; empty and error+Retry states render.
3. Vitest: Add agent posts `{name, canvas_id, tags}`, then shows one-liner containing `--token gha_` and
   env file; closing the dialog removes the secret from the DOM.
4. Vitest: rename sends PATCH and updates row; 409 shows "Name already used"; Esc cancels without request.
5. Vitest: rotate and revoke require confirm and call the right endpoints; rotate shows the new secret once.
6. Vitest: enrolment key create sends `max_uses`/`expires_at` only when filled; one-liner uses `--key ghk_`;
   unusable keys show "Expired" or "Used up".
7. Dialog: Esc closes and focus returns to "Add agent" (tested).
8. Commit: `feat: Agents settings UI (34b2)`.
