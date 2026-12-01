# 31a2 Map header strip and recent changes

## Goal
Record device lifecycle events per canvas and show them on the Map: a slim header strip (scanned ago,
up/down counts, link count, Scan now) and a collapsible "Recent changes" feed. Backend + UI, one session.

## Backend (files)
- `backend/gridhaven/models/event.py` (new): `NodeEvent` table `node_events`: id, canvas_id (FK canvases,
  ondelete CASCADE, indexed), node_id (FK nodes, ondelete SET NULL, nullable), node_label (String 120,
  snapshot so deleted nodes still read), kind (String 16: `created|down|up|ip_changed|deleted`),
  detail (String 255, nullable, e.g. `10.0.0.5 -> 10.0.0.6`), at (DateTime tz, indexed). Export in `models/__init__.py`.
- `backend/gridhaven/migrations/versions/0006_node_events.py`: create table + index `(canvas_id, at)`; downgrade drops.
- `backend/gridhaven/events_log.py` (new): `record(session, node, kind, detail=None, at=None)` adds a row
  (no commit). Called from:
  - `api/nodes.py` create (`created`), delete (`deleted`, before delete), update when `ip` changes (`ip_changed`, detail `old -> new`, empty shown as `none`).
  - `api/discovery.py` accept/bulk accept and `imports/apply.py` node creation (`created`, detail `via scan|proxmox|import`), imports IP change on upsert (`ip_changed`).
  - `checks/scheduler.py::_record` when `changed` and new state is `down` (`down`) or `up` with previous `down`/`degraded` (`up`); detail = check name. Unknown->up is NOT an event.
- Retention: delete events older than 30 days in the same place check-result retention runs.
- `backend/gridhaven/api/canvases.py`: `GET /api/canvases/{id}/changes?limit=20` (1..100, default 20) ->
  `list[NodeEventRead]` newest first: `{id, node_id: int|null, node_label, kind, detail: str|null, at}`. 404 unknown canvas.
- `GET /api/canvases/{id}/summary` -> `{nodes: int, up: int, down: int, degraded: int, unknown: int,
  links: int, last_scan_at: str|null, last_scan_cidr: str|null}`; node state = worst check state as in
  `/status` (no checks = unknown); last scan = most recent `ScanJob` with `finished_at` (global).
- Schemas in `backend/gridhaven/schemas/event.py`. Seed: demo creates `created` events for its nodes.
- Publish SSE `{"type":"node_event","canvas_id":..}` after commit of any recorded event (use `checks/events.publish`).
- Tests `backend/tests/test_node_events.py`: create/patch ip/delete produce events in order; down then up
  via `_record` produces 2 events, unknown->up produces none; discovery accept produces `created`;
  `/changes` limit + 404; `/summary` counts with mixed check states and last scan; migration up/down in `test_migrations.py`.

## Frontend (files)
- `frontend/src/api/types.ts`, `client.ts`: `NodeEvent`, `CanvasSummary`, `api.canvases.changes(id, limit?)`, `api.canvases.summary(id)`.
- `frontend/src/canvas/MapHeader.tsx` + `mapHeader.css` (new): strip directly under the top bar on `/canvas/:id`.
  Content: "Scanned 3m ago" (use `relativeTime.ts`; "Never scanned" when null), up count (green dot + "12 up"),
  down count (red dot + "2 down", shape cue: dot with ring; hidden "0 down" still shows as muted),
  "18 links", "Scan now" button. Scan now: POST `/discovery/scans` with `last_scan_cidr`; if null, link to `/discovery`.
  After start show "Scanning…" until the job finishes (poll `scans.get` every 2 s, max 5 min), then refetch summary.
  Hidden in share view (Scan now only) and read-only mode.
- `frontend/src/canvas/RecentChanges.tsx` (new): collapsible panel bottom-left above the canvas (not over
  minimap/controls bottom right), header "Recent changes (N)" button with `aria-expanded`, collapsed by
  default, state persisted in localStorage `gridhaven.changes.open`. Rows: kind icon + text ("core-sw went down",
  "nas IP changed 10.0.0.5 -> 10.0.0.6", "New device ap-hall"), relative time with `title` absolute time;
  clicking a row with node_id selects the node and opens the DeviceDrawer.
- `CanvasView.tsx`: mount both; refetch summary + changes on SSE `check_state` and `node_event` (debounce 500 ms) and after node create/delete/save.

## States
- Header: loading = skeleton pills with fixed width (no layout shift); error = muted "Status unavailable" + Retry.
- Feed: loading = 3 skeleton rows; empty = "No changes yet. New devices, outages and IP changes appear here.";
  error = inline message + Retry. All in all 7 themes.

## Taste rules
Tabular numerals for counts and times; 4/8 spacing; strip height 40 px, single line, wraps to two at 390 px
with no horizontal scroll; status never colour-only (text + shape); no emoji; focus rings visible; buttons
have accessible names; motion only when `prefers-reduced-motion` allows; tokens only, no hard-coded colours.

## Acceptance
1. `ruff check`, `pytest` pass; new tests above present and green; migration 0006 upgrades and downgrades.
2. `npm run lint`, `typecheck`, `vitest`, `build` pass; vitest for MapHeader (loading, error, never scanned,
   counts, Scan now with/without cidr) and RecentChanges (empty, rows text, toggle persistence, row click callback).
3. `curl /api/canvases/1/summary` on the seeded demo returns correct node and link counts.
4. Screenshot `docs/screenshots/canvas-header-changes.png` (feed open) via a script in `frontend/scripts/`; `npm run check:layout` still exits 0.
