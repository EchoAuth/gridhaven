# Services page: all checks table with uptime and history strip

Milestone 32a. Goal: a `/services` screen listing every check across all canvases, one row each, with
live status, last result, uptime 24h/7d/30d, a 24-bar history strip, filters and "only down".

## Backend
- New `backend/gridhaven/api/services.py`, `router = APIRouter(tags=["services"])`, include it in
  `main.py` under `protected` after `checks.router`. Schemas in `backend/gridhaven/schemas/services.py`
  (export from `schemas/__init__.py`).
- `GET /api/services?canvas_id=&state=&kind=&q=` -> `list[ServiceRow]`, ordered down first, then node
  name, then check id. `state` in up|down|unknown; `q` is case-insensitive substring over node name,
  node ip, check target. All params optional. Unknown `canvas_id` -> empty list (not 404).
- `ServiceRow`: `check_id, node_id, node_name, node_ip|null, node_type, canvas_id, canvas_name,
  zone_id|null, zone_name|null, kind, target, port|null, enabled, interval_s, state (last_state),
  last_change_at|null, last_at|null, last_latency_ms|null, last_detail ("" if none),
  uptime: {h24, d7, d30}` each `{pct: float|null, samples: int, coverage_s: int}`, and
  `history: list[{start, state}]` exactly 24 buckets.
- Uptime = up results / (up+down results) in the window, `unknown` results excluded; `pct` null when
  no up/down samples. `coverage_s` = seconds from the oldest result in the window to now (capped at
  the window) so the UI can flag "14d of data" when retention (`check_retention_days`, default 14) is
  shorter than 30d. Compute all windows with grouped SQL (one query per window, `GROUP BY check_id`),
  never per-row queries.
- History: 24 hourly buckets ending at the current hour (bucket 23 = current hour). Bucket state:
  `down` if any down result, else `up` if any up, else `none` (no data). Compute in Python from one
  query of results since now-24h for the returned check ids.
- Tests `backend/tests/test_api_services.py`: seeded results with fixed timestamps (freeze `now` via an
  injectable helper `services._now()` monkeypatched) verify pct per window, unknown excluded, null
  with no samples, coverage_s capped, 24 buckets with correct states, filters (canvas_id, state,
  kind, q), ordering, 401 without session, query count does not grow with row count (assert via
  SQLAlchemy `before_cursor_execute` counter with 3 vs 30 checks).

## Frontend
- Types `ServiceRow`, `UptimeWindow`, `HistoryBucket` in `src/api/types.ts`; client
  `api.services.list(params)` in `src/api/client.ts` building the query string; client test.
- `src/pages/Services.tsx` + `src/pages/services.css`, lazy route `/services` in `src/routes.tsx`,
  sidebar item "Services" (after Canvas) in `src/app/AppShell.tsx` with a new original SVG icon in
  `src/icons/`, palette commands "Go to Services" and "Services: only down" (opens `/services?down=1`)
  in `src/app/commands.tsx`.
- Table columns: status (dot + text label, non-colour cue), device (link to `/canvas/:canvas_id`
  with `?node=<id>` if supported, else canvas), service (kind + port), target (mono, truncated with
  title), last result (relative time + latency ms tabular numerals), uptime 24h/7d/30d (one decimal,
  "n/a" when null, small "14d of data" hint when coverage_s < window), history strip (24 bars, up
  / down / none colours from theme tokens, each bar has `title` "HH:00 up|down|no data", strip has
  `aria-label` summary e.g. "Last 24 h: 22 up, 1 down, 1 no data"), Run now icon button
  (`api.checks.run`, then refetch that row, aria-label "Run check now for <node> <kind>").
- Filter bar: search input (debounced 250 ms, `/` focuses it on this page), canvas select, kind
  select, "Only down" toggle. Filters mirror URL search params (`q, canvas, kind, down=1`) so reload
  and palette links work.
- Live: subscribe to SSE `check_state` events (reuse `eventsUrl` pattern from `useLiveStatus`),
  debounced 500 ms refetch; plus a 60 s polling refresh. Show the existing `LiveIndicator`.
- States: loading (skeleton rows, 6, same height as real rows, no layout shift); empty with no checks
  at all ("No services yet" + one line explaining checks are added from a device on the Map + button
  to `/canvas`); empty after filtering ("No services match" + Clear filters button); error (message +
  Retry); only-down with zero results shows a positive "Everything is up" state.
- At 390 px: table becomes stacked cards (status, device, service on top line; uptime and strip
  below); no horizontal page scroll.
- taste-skill rules: theme tokens only (no raw hex), 4/8 spacing rhythm, tabular numerals for all
  numbers, status never colour-only, visible focus rings, icon buttons named, sticky table header,
  restrained motion (no animation when `prefers-reduced-motion`), works in all 7 themes.
- Tests `src/pages/Services.test.tsx`: renders rows from mocked client, each of the 5 states, URL
  params drive filters, Only down toggle updates URL and request, Run now calls API, history strip
  aria-label, SSE event triggers refetch (mock EventSource), axe-style check like other pages.

## Acceptance
- `ruff check`, `ruff format --check`, `pytest` pass in `backend/`; `npm run lint`, `npm run
  typecheck`, `npx vitest run`, `npm run build` pass in `frontend/` (bundle budget still met).
- With the demo seed and the app running, `/services` lists every demo check; "Only down" shows only
  down rows; uptime and strip render; no horizontal scroll at 390 px; screenshot saved to
  `docs/screenshots/services.png`.
