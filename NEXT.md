# Settings screen UI (19b)

## Goal
Replace the `/settings` Placeholder with a real Settings screen: API tokens, read-only share link,
app info and Cloudflare tunnel state. Backend and typed client already exist (19a, 18b): use
`api.system.get`, `api.tokens.{list,create,revoke}`, `api.share.{get,enable,disable}` from
`frontend/src/api/client.ts`. No backend changes.

## Files
- Create `frontend/src/pages/Settings.tsx` (page layout, 4 sections) and `frontend/src/settings/`:
  `TokensSection.tsx`, `ShareSection.tsx`, `SystemSection.tsx` (app info + tunnel card),
  `CopyField.tsx` (read-only monospace input + Copy button), `settings.css`, `format.ts`
  (`formatUptime(s)` -> "3d 4h", "2h 05m", "45s"; relative/absolute date helper).
- Tests: `frontend/src/settings/TokensSection.test.tsx`, `ShareSection.test.tsx`,
  `SystemSection.test.tsx`, `format.test.ts`.
- Edit `frontend/src/routes.tsx`: `settings` route renders `<Settings />`; remove Placeholder import if unused.
- Edit `frontend/src/app/AppShell.tsx`: palette commands (not in read-only mode)
  `settings:token` "Create API token" (group App) and `settings:share` "Manage share link" (group App);
  both navigate to `/settings` with `state: { focusToken: stamp() }` / `{ focusShare: stamp() }`,
  the page focuses the token name input / share section heading button accordingly (same pattern as Discovery).
- Keep `frontend/src/app/AppShell.test.tsx` green: it mounts `/settings` with fetch mocks returning
  `{}` / `[]` for unknown URLs, so every section must tolerate malformed data (treat as error state, never throw).

## Behaviour
Tokens section: form with "Token name" input (1-80 chars, trimmed; inline error if empty) + "Create token".
On 201 show a one-time callout with the secret in `CopyField`, text "Copy this token now. It will not be
shown again.", and a "Done" button that dismisses it (secret dropped from state). Table: name, prefix
(monospace, `prefix…`), created, last used ("Never" when null), Revoke button. Revoke asks
`window.confirm("Revoke token <name>? Clients using it stop working immediately.")`, then DELETE and remove row.
Usage hint below table: `Authorization: Bearer <token>`.
Share section: shows Enabled/Disabled with `created_at`. Disabled -> "Enable share link".
Enabled -> "Rotate key" (confirm: old link stops working) and "Disable" (confirm). The key is only
returned by POST, so after enable/rotate show the full URL `${location.origin}/share/${key}` in
`CopyField` with "Shown once"; after reload show "Link active. Rotate to get a new URL."
System section: app name, version, python, database, data dir (monospace), checks enabled, uptime
(`formatUptime`, tabular numerals), started at. Tunnel card: state pill with dot
(connected = ok colour, disconnected/unreachable = error colour, unknown = warning, not_configured = muted),
connections count, detail text, checked_at, "Refresh" button re-fetching `/api/system`.
not_configured copy: "No tunnel token set. Add CF_TUNNEL_TOKEN to .env to connect." Never render any token
for the tunnel; show `metrics_url` only.
Copy: `navigator.clipboard.writeText`; button text flips to "Copied" for 2 s; if clipboard rejects,
select the input text and show "Press Ctrl+C to copy".

## States (per section, independent)
Loading: one muted line ("Loading tokens"), no spinners over layout. Error: inline message with
`ApiError` detail + "Retry" button. Empty tokens: "No API tokens. Create one for scripts and integrations."
Mutation errors show inline next to the control, buttons disabled while pending.

## Taste-skill rules
Read `~/.claude/skills/taste-skill/SKILL.md` and apply it. Calm dense ops console: sections as plain
bordered panels with `h2` headers, no cards-in-cards, no gradients, no glassmorphism, no emoji, no hero.
Use existing tokens from `styles/tokens.css` only (one accent, 4/8 px rhythm), tabular numerals for
uptime/counts/dates, monospace for secrets/paths. Two-column grid >= 900 px, single column below;
at 390 px tables become stacked rows with no horizontal overflow. Accent only on primary actions;
destructive buttons use the error token. Labels on every input, focus-visible rings, `aria-live="polite"`
for the one-time secret and copy feedback.

## Acceptance criteria
1. `/settings` renders headings "API tokens", "Share link", "System", "Cloudflare Tunnel".
2. Creating a token calls POST `/api/tokens` with `{name}`, shows the secret once with Copy, and the
   new row appears; after "Done" the secret is no longer in the DOM.
3. Empty name shows a validation error and makes no request.
4. Revoke calls DELETE `/api/tokens/:id` only after confirm returns true; cancelled confirm makes no request.
5. Enable share shows a URL ending in `/share/<key>`; Disable calls DELETE `/api/share` after confirm.
6. Tunnel card shows "Connected" with connection count for `state: "connected"`, and the not_configured
   copy for `not_configured`; no string containing "token" value from any API field leaks besides token prefixes.
7. Each section shows its error state with Retry when its request fails, without breaking other sections.
8. `formatUptime` unit-tested (0, 59, 3600+300, 3*86400+4*3600).
9. Palette contains "Create API token" and "Manage share link"; hidden in share view.
10. `make lint test build` (ruff, pytest, eslint, vitest, vite build) passes.
