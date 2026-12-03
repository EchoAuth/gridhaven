# Fleet page UI (34g2)

## Goal
Monitor > Fleet: one dense table of every agent from `GET /api/fleet` (backend shipped in 34g1, client
method `api.fleet.list(params)` and types `FleetOut`/`FleetRow`/`FleetCounters` already exist). Frontend only.

## Files
- Create `frontend/src/pages/Fleet.tsx`, `frontend/src/pages/fleet.css`, `frontend/src/pages/Fleet.test.tsx`
- Create `frontend/src/agents/MetricSpark.tsx` (+ `MetricSpark.test.tsx`): tiny SVG line/bar for
  `(number|null)[]` on a fixed 0..100 scale, gaps for null, `role="img"` + `aria-label`
  ("CPU last 24 h: avg 12 %, max 40 %"), stroke from theme tokens (no hard-coded colours)
- Add `FleetIcon` (original SVG, same 16/20 px grid and stroke as siblings) to `frontend/src/icons/nav.tsx`
- `frontend/src/app/nav.ts`: Monitor group entry `{ to: "/fleet", label: "Fleet", Icon: FleetIcon,
  keywords: ["agents", "vps", "hosts"] }` directly after Health (palette command is generated from nav)
- `frontend/src/routes.tsx`: lazy `Fleet` route `fleet`
- `docs/pages.md`: add a Fleet section; `frontend/src/agents/format.ts` reuse `formatUptime`/`formatPct`

## Data
- Fetch once on mount, refetch every 30 s while the tab is visible, manual Refresh button.
- Filters are applied server-side via query params (`zone_id`, `tag`, `status`, `problems`) and mirrored
  in the URL search params (`?zone=3&tag=prod&status=offline&problems=1&sort=cpu_pct&dir=desc&group=zone`)
  so a reload keeps state. Zone and tag option lists are derived from the unfiltered first response.
- Sorting is client-side on any column; default: status (offline first, then degraded, warn, ok), then name.

## Screen
- Header: title "Fleet", "updated Ns ago", Refresh button.
- Counter strip (tabular numerals): Total, Online, Offline, Problems, Need updates. Each counter is a
  button that applies the matching filter (Offline -> status=offline, Problems -> problems=1,
  Need updates -> client filter `updates_pending > 0`); active one has `aria-pressed="true"`.
  "Outdated agents" is NOT shown yet (arrives in 34h).
- Filter bar: zone select, tag select, status select (all/online/offline/ok/warn/degraded/unknown),
  "Only problems" switch, Group by select (none/zone/tag first), Clear filters link when any set.
- Table columns: Name (+ hostname muted), Status (dot + text label, never colour only), Last seen
  (relative), Load, CPU %, RAM %, Disk %, Uptime, Containers `up/total`, Updates (`n` + `s` security
  marker), Cert days (warn style <= 14, danger <= 3), Version, 24 h CPU and RAM sparklines.
  Null metrics render as an em dash. Numbers right-aligned, `font-variant-numeric: tabular-nums`.
- Sortable headers are buttons with `aria-sort` on the `th`.
- Group headers: when grouped, a full-width row per group with name and "n online / m" count; rows
  without a zone go under "No zone", tag grouping uses first tag or "Untagged".
- Row click or Enter on the focused row navigates to `${base}/canvas/${canvas_id}?node=${node_id}`
  (use `useBasePath`, same as Health); rows without node/canvas are not clickable and say why on hover.
- Problems: row gets a left accent bar and a `title` listing `row.problems`.
- 390 px: table scrolls inside its own container (`overflow-x: auto`), page never scrolls horizontally;
  name column sticky left; counters wrap into a 2-col grid.

## States
- Loading: skeleton counter strip + 6 skeleton rows (no spinner-only screen).
- Empty (no agents at all): purposeful empty state, "No agents yet", one sentence, button "Add agent"
  linking to `/settings#agents`.
- Empty after filter: "No agents match these filters" + Clear filters button.
- Error: inline error with message and Retry; on refetch errors keep showing stale data with a small
  "Last refresh failed" note.

## Taste-skill rules
Calm dense ops-console table, tokens only (works in all 7 themes incl. Ink and Slate Contrast),
4/8 px rhythm, tabular numerals, one accent colour, no emoji, no gradients, no glass cards, visible focus
rings, status never colour-only, motion none beyond existing hover transitions.

## Acceptance criteria
1. `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` pass; bundle budget still passes.
2. Fleet.test.tsx (mocked `api.fleet.list`): renders rows and counters; clicking a sortable header
   reorders rows and sets `aria-sort`; selecting status/zone/tag/problems calls `api.fleet.list` with the
   right params and updates the URL; grouping by zone renders group header rows with counts; row click
   navigates to `/canvas/<canvas_id>?node=<node_id>`; loading, empty, filtered-empty and error+Retry states.
3. MetricSpark.test.tsx: null gaps, 0..100 scale, aria-label text.
4. nav.test.ts still passes (Fleet has a nav entry and palette command); `/fleet` lazy route resolves.
5. No new axe-style violations in the existing a11y vitest pattern applied to Fleet.
6. Commit: `feat: Fleet page UI (34g2)`.
