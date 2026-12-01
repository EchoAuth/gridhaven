# Health page UI (32b2)

## Goal
Ship `/health`: every health item (cert, pool, psu, sensor, disk, container) grouped by device, with
states ok / needs a look / degraded, a "Problems only" toggle and manual add/edit/delete. Backend and
typed client (`api.health.*`, types in `frontend/src/api/types.ts`) already exist from 32b1; no backend changes.

## Files
- Create `frontend/src/pages/Health.tsx`, `frontend/src/pages/health.css`, `frontend/src/pages/Health.test.tsx`
- Create `frontend/src/pages/HealthItemForm.tsx` (side panel / dialog form, reuse existing form styles)
- Change `frontend/src/routes.tsx`: lazy `Health` route at `path: "health"` (next to `services`)
- Change `frontend/src/app/AppShell.tsx`: sidebar entry `{ to: "/health", label: "Health", Icon: HealthIcon }`
  after Services; palette commands `health:go` "Go to Health" and `health:problems` "Health: problems only"
  (navigates to `/health?problems=1`)
- Change `frontend/src/icons/nav.tsx`: add original `HealthIcon` SVG in the same style as `ServicesIcon`

## API used (existing)
- `api.health.summary({ canvas_id?, problems? })` -> `HealthDeviceGroup[]` (node_id, node_name, node_type,
  canvas_name, state, counts, items[])
- `api.health.create(HealthItemCreate)`, `api.health.update(id, HealthItemUpdate)`, `api.health.remove(id)`
- Node picker: existing canvases/nodes client calls (list canvases, then nodes of chosen canvas)
- Data shapes per kind (422 on invalid; show `detail` message inline):
  cert {expires_at, issuer?, subject?}; pool {used_pct 0-100, status online|degraded|faulted, last_scrub_at?};
  psu {status ok|failed|absent, watts?}; sensor {type temp|fan, value, unit}; disk {smart passed|failed|unknown,
  wear_pct?, reallocated?, temp_c?}; container {health healthy|unhealthy|starting|none, status?}

## Screen
- Header: title "Health", counts (ok / needs a look / degraded / unknown) in tabular numerals,
  "Problems only" toggle (synced to `?problems=1`), canvas filter select, kind filter select, "Add item" button.
- Body: one section per device (name, type icon, canvas name, worst-state badge), rows per item:
  kind, name, key value (e.g. "expires in 23 d", "71% used, scrub 9 d ago", "48 C", "SMART passed, wear 12%"),
  state badge, source chip (manual / plugin source / https-check), observed "N ago", row actions edit/delete.
- Labels: state `warn` displays as "Needs a look"; `degraded` as "Degraded". Badges use shape + text, never colour only.
- Form: node picker, kind select (disabled on edit), name, kind-specific fields, optional warn/crit override
  numbers; explicit Save, Cancel; delete asks for confirmation.
- States: loading (skeleton rows, not a spinner-only page); error (message + Retry); empty with no items
  ("No health items yet" + one line on plugins/HTTPS checks + "Add item" button); empty under Problems only
  ("Nothing needs a look" calm confirmation, link to show all).

## Taste-skill rules
Calm dense ops table, theme tokens only (no hard-coded colours), one accent, tabular numerals for metrics,
4/8 px rhythm, no emoji, no gradients/glass cards, purposeful empty states, visible focus rings, labelled
icon buttons, usable at 390 px with no horizontal page scroll (table collapses to stacked rows).

## Acceptance criteria
1. `/health` renders groups from mocked `api.health.summary`; device worst state and per-item states shown with text labels.
2. Toggling "Problems only" calls summary with `problems: true` and updates URL to `?problems=1`; loading `/health?problems=1` starts toggled.
3. Loading, error (Retry refetches), empty and problems-empty states each covered by a vitest.
4. Add form posts `api.health.create` with correct kind data (e.g. sensor temp 48 C); a 422 shows the message inline and keeps the form open.
5. Edit calls `api.health.update`; delete confirms then calls `api.health.remove`; list refreshes after each.
6. Sidebar shows Health link; palette contains "Go to Health" and "Health: problems only" (AppShell test).
7. axe-style a11y check in Health.test passes; `npm run lint`, `typecheck`, `test`, `build` green; bundle budget still met.
