# Alerts page core (32d1)

Goal: frontend only. A `/alerts` page over the existing backend (32c1/32c2a/32c2b): summary, master
switch, open and history tables with detail, targets management with Send test, help block. Rules,
YAML export and per-service switches are NOT in scope (32d2/32d3). No backend changes.

## Files
- `frontend/src/pages/Alerts.tsx` (new, default export), `frontend/src/pages/alerts.css` (new).
- `frontend/src/pages/AlertTargetForm.tsx` (new): create/edit form inside the existing
  `../models/Dialog`, one field set per `AlertTargetKind`.
- `frontend/src/icons/nav.tsx`: add `AlertsIcon` (original bell-like SVG, 24 viewBox, currentColor,
  same stroke width as the other nav icons).
- `frontend/src/routes.tsx`: lazy `Alerts`, route `alerts`.
- `frontend/src/app/AppShell.tsx`: NAV entry `/alerts` "Alerts" after Health (not in SHARE_NAV);
  palette commands `alerts:go` "Go to Alerts" and `alerts:new-target` "Alerts: add target"
  (navigates to `/alerts?new-target=1`, which opens the form).
- `frontend/src/pages/Alerts.test.tsx` (new), update `AppShell.test.tsx` if it snapshots NAV.

## API used (already in `api/client.ts`; do not change shapes)
`api.alerts.summary()`, `api.alerts.list({state:"open"|"all", limit})`, `api.alerts.get(id)`,
`api.alerts.master.get()/set(enabled)`, `api.alerts.targets.list/create/update/remove/test`.

## Screen layout (top to bottom)
1. Header: h1 "Alerts"; summary line "Services with alerts: n of m" (tabular numerals) with a link
   "Enable more" to `/services`; open count; enabled targets count. Master switch
   (`role="switch"`, `aria-checked`, label "Send alerts") with caption "from .env" when
   `source==="env"`. Toggling calls `master.set`, optimistic, reverts + inline error on failure.
2. Collapsible `<details>` "How alerts work" (closed by default): per-service opt-in, threshold N,
   one message per root cause (folded children), recovery, cooldown, quiet hours, master switch.
3. Open alerts table: service (check label), device (node label, plain text),
   opened (relative, `formatAgo`/`useNow` from `canvas/relativeTime`), duration
   (`1h 4m` style, tabular), folded count chip "+k folded", messages status chip.
4. History table (`state:"all"`, limit 100) with a state chip (open/resolved, text not only colour)
   and the same columns plus resolved time.
5. Clicking a row (or Enter on its focused button) opens a detail drawer/Dialog from `alerts.get`:
   children list (folded alerts) and messages table (target, kind, status, attempts, last_error,
   sent_at). Own loading/error state.
6. Targets section: rows name, kind, enabled toggle (`update {enabled}`), "secret set" badge when
   `secret_set`, actions Send test, Edit, Delete (confirm). Send test shows result inline per row
   (`sent` / `failed: detail`), button disabled while pending. "Add target" button.

## Target form per kind (config keys sent in `config`, secrets in `secret`)
log: none. webhook/discord/slack: secret `url`. telegram: config `chat_id`, secret `token`.
ntfy: config `server` (default https://ntfy.sh), `topic`; secret `token` optional.
gotify: config `server`; secret `token`. smtp: config `host`, `port` (587), `username`, `from`,
`to`, `starttls` (true); secret `password`. Edit mode: secret inputs empty with placeholder
"Unchanged" and omitted from the PATCH unless typed. Never render a secret value. Client-side
required-field validation; server 422/409 message shown in the form.

## States
- Loading: skeleton rows (as Health page). Error: `role="alert"` notice with Retry per section.
- Empty: no services alerting -> "No services have alerts on" + link to `/services`; no alerts ->
  "No alerts yet"; no targets -> "Add a target so alerts can be delivered" + Add target button.
- Master off: a visible banner "Sending is paused" above the tables.

## Taste-skill rules
One system (reuse `pages.css` table, chip, button and Dialog styles; one radius scale; no new
colours, tokens only); Keyboard and head (every control named, switches announce state, focus ring,
dialog traps focus and returns it); Copy and links (headings name things, buttons verb+object: "Add
target", "Send test", "Delete target"); works in all 7 themes and at 390 px (tables scroll inside
their own container, no page horizontal scroll); tabular numerals for counts and durations.

## Acceptance criteria
1. `/alerts` reachable from sidebar and palette; `?new-target=1` opens the target form.
2. Vitest with mocked `api`: summary text "Services with alerts: 2 of 5"; master toggle calls
   `master.set(false)` and reverts on rejection; open and history tables render rows; row click
   loads detail with messages.
3. Target form: creating a telegram target sends `{kind:"telegram", config:{chat_id}, secret:{token}}`;
   editing without typing a secret sends no `secret` key; Send test shows "sent" or the failure detail.
4. Empty, loading and error states each covered by a test; an axe-style check passes (pattern from 24a).
5. `npm run lint`, `typecheck`, `test`, `build` green; bundle budget still met; backend untouched.
