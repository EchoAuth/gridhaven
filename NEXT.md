# 31a1 Map detail drawer

## Goal
Clicking a device on `/canvas/:id` opens a read-first detail drawer (not the edit form). Edit is one
click away. Same drawer (without edit/add-cable) in the share view. Header strip and recent-changes
feed are NOT in scope (31a2). Front panel is NOT in scope (31b); do not render a placeholder for it.

## Backend
- `backend/gridhaven/schemas/check.py` `NodeStatus`: add `last_seen: datetime | None` (UTC, same
  validator as `at`) and `last_change_at: datetime | None`.
- `backend/gridhaven/api/checks.py` `canvas_status`: `last_seen` = max `CheckResult.at` with
  state `up` over the node's enabled checks (one grouped query, no N+1); `last_change_at` = max
  `Check.last_change_at`. No migration needed.
- `backend/tests/test_api_checks.py`: node with up results gets
  latest up `at`; node with only down results gets `last_seen: null`.

## Frontend files
- `frontend/src/api/types.ts`: `NodeStatus` gains `last_seen: string | null; last_change_at: string | null`.
- `frontend/src/live/useLiveStatus.ts`: keep `lastSeen` per node; on SSE `check_state` with
  `state === "up"` set it to `ev.at`.
- New `frontend/src/canvas/DeviceDrawer.tsx` + `DeviceDrawer.test.tsx` + `drawer.css`.
- New `frontend/src/canvas/relativeTime.ts` + test: `formatAgo(iso, now)` -> "12s ago", "4m ago",
  "3h ago", "2d ago", "never" for null; tick every 1 s while drawer open (single interval).
- New `frontend/src/canvas/mgmtUrl.ts` + test: `meta.mgmt_url` if it parses as http/https; else
  for type hypervisor with `meta.proxmox` or a service port 8006 -> `https://<ip>:8006`; else null.
  Never return `javascript:` or other schemes.
- `frontend/src/canvas/NodeForm.tsx`: optional fields Model, OS, Serial, Management URL stored in
  `meta.model`, `meta.os`, `meta.serial`, `meta.mgmt_url` (merge into existing meta, never drop keys).
- `frontend/src/pages/CanvasView.tsx`: `PanelState` gains `{ mode: "edit-node"; id }`. Node click ->
  `{mode:"node"}` renders `DeviceDrawer` inside `EditorPanel`; Edit button -> `edit-node` shows the
  current `NodeForm` + delete; Cancel/Save return to the drawer. Move NodeDocsButton and
  ChecksSection into the drawer. `ShareView` uses the drawer with `readOnly` (replaces DetailList for nodes).

## Drawer content (top to bottom)
1. Header: type icon (existing icon set, type hue), name (600), model (muted, if set), IP in mono,
   status pill: dot + word (Up/Down/Degraded/Unknown, never colour only) + "seen 12s ago".
2. Actions row: Edit (primary, hidden readOnly), Device page (NodeDocsButton), Add cable (hidden
   readOnly), Manage (external link `target=_blank rel="noopener noreferrer"`, only when mgmtUrl).
   Add cable: inline select of other devices on this canvas (searchable by label/IP) + kind
   (default ethernet) + Create; uses existing `createLink`; new edge appears, history unchanged.
   Duplicate source/target pair shows inline error "Already connected".
3. Details grid (`<dl>`, two columns >= 480 px, one below): Kind, Mgmt IP, Hostname, OS, Serial, MAC
   (mono), Seen by (`meta.discovery.source` / "proxmox" / "import" / "manual"), First seen
   (`created_at`), Last seen. Empty values omitted, not "-".
4. Connections: one row per link touching the node: peer icon + name, link kind, label/VLAN/speed
   if set, peer status dot. Clicking a row selects and centres the peer and opens its drawer.
   Empty: "No connections yet. Drag from a handle or use Add cable."
5. Checks: existing ChecksSection.

## States
- Loading: node records come from the loaded canvas, so no spinner; status not yet loaded shows
  "Unknown" + "not checked yet".
- Error / gone: node deleted elsewhere -> existing `Gone` component.
- Drawer width 360 px on desktop, full-width bottom sheet below 640 px, no horizontal scroll at 390 px.

## Taste-skill rules
Calm dense ops console; tokens only (no hex in CSS); tabular numerals for times/counts; 4/8 rhythm;
one accent (Edit only); status never colour-only; visible focus rings; Esc closes (existing
handler); icon buttons have accessible names; no emoji, no gradients, no glass cards.

## Acceptance
- `cd backend && ruff check . && pytest` green incl. new last_seen tests.
- `cd frontend && npm run lint && npm run typecheck && npx vitest run && npm run build` green.
- Vitest: clicking a device opens drawer with heading = label, IP, status word; Edit shows NodeForm;
  Cancel returns to drawer; connection row click switches drawer to peer; Add cable calls
  `createLink` with chosen target; readOnly hides Edit and Add cable; Manage link only for http(s).
- `formatAgo` and `mgmtUrl` unit tests cover null, seconds/minutes/hours/days, bad schemes.
- `npm run check:layout` still exits 0; screenshot `docs/screenshots/canvas-drawer.png` of demo
  canvas with pve-01 drawer open (Graphite theme).
