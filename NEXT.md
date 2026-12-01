# 31c2 Per-port table UI

## Goal
Show the merged per-port view (`GET /api/nodes/{id}/ports`, shipped in 31c1) in the device drawer:
the front panel is coloured from real port state, a port table lists every port with source
chips, clicking a port on the panel focuses its table row, and one port can be edited manually.
Frontend only. Do not change backend code; client methods `api.listPorts/putPort/deletePort` and
types `NodePorts`, `PortRow`, `PortUpdate`, `PortObservation` already exist in `frontend/src/api/`.

## Files
- `frontend/src/models/FrontPanel.tsx`: add optional prop `stateByKey?: Record<string, PortState>`
  keyed by `"<group>:<number>"` (same as backend `port_key`), taking precedence over `states`
  (labels can collide across groups). `onPortClick` gains a 2nd arg `key: string`. Optional prop
  `selectedKey?: string` adds class `fp-port--selected` and `aria-pressed` on that port.
- `frontend/src/ports/usePorts.ts` (new): hook `usePorts(nodeId, enabled)` returning
  `{ state: {status:"loading"} | {status:"error", message} | {status:"ready", data: NodePorts}, retry, reload }`.
  Refetch on `nodeId` change; ignore stale responses.
- `frontend/src/ports/PortTable.tsx` (new): table with columns Port (label + group), State,
  Speed (`speedText` from FrontPanel), PoE W, VLAN (untagged + tagged as `10, 20+30`), Connected to
  (peer label + port key, or em dash), Sources (one chip per `sources[].source`, `title` =
  observed_at relative time). Props `{ rows, selectedKey, onSelect(key), onEdit(row), readOnly }`.
  Selected row: `aria-selected`, scrolled into view (`scrollIntoView({block:"nearest"})`), focused.
  Numbers in mono with tabular numerals. Filter chip row: All / Up / Down / Unidentified (client-side).
- `frontend/src/ports/PortEditForm.tsx` (new): edits one port: state select, speed (Mbps), PoE W
  (hidden if `!poe_capable`), VLAN (1-4094), tagged VLANs (comma list), description (max 120),
  connected node (select from canvas nodes passed in) + peer port key text. Explicit Save -> `putPort`,
  "Clear manual" -> `deletePort` (only when a `manual` source exists). Client validation mirrors
  backend ranges; show 422 `detail` from the server inline. Cancel restores the table.
- `frontend/src/ports/ports.css` (new), using existing tokens only (no hard-coded colours).
- `frontend/src/canvas/DeviceDrawer.tsx`: in the Front panel section, pass `stateByKey` built from
  `rows.map(r => [r.key, r.panel_state])` and `selectedKey`; add a "Ports" section below it
  (only when `node.model_slug`) with `PortTable`, or `PortEditForm` when editing. After a successful
  save/delete call `reload()`. `readOnly` (share view) hides Edit buttons and the form.
- Tests: `frontend/src/ports/PortTable.test.tsx`, `PortEditForm.test.tsx`, extend
  `FrontPanel.test.tsx` and `DeviceDrawer.test.tsx`.

## States (Ports section)
- Loading: skeleton of 4 rows with `role="status"` `aria-label="Loading ports"`.
- Error: `role="alert"` "Ports unavailable" + Retry button calling `retry`.
- Empty (`ports.length === 0`): "No ports in this model" plus link to `/models/<slug>`.
- No observations (all rows `sources` empty): table still renders, with a one-line hint
  "No port data yet. Edit a port to record cabling manually." (hidden when readOnly).
- Saving: Save button disabled with "Saving..."; error stays in the form, values kept.

## Taste-skill rules that apply
- Rule 2: every visual renders at 1440, 1024, 768, 390; at 390 the table scrolls inside its own
  container (no page horizontal scroll), front panel keeps its sideways scroll.
- Rule 4: table, chips and form share the drawer section's left/right edges.
- Rule 5: buttons and chips step on hover and press on click via existing button classes; no
  new animations beyond that; respect `prefers-reduced-motion`.
- Rule 1: no caption under the front panel SVG.

## Acceptance criteria (vitest unless noted)
1. FrontPanel with `stateByKey={{"lan:3":"known"}}` renders port lan:3 with `data-state="known"`
   even when another group has a port labelled "3"; clicking calls `onPortClick("3","lan:3")`.
2. Drawer with mocked `listPorts` colours ports from `panel_state`; clicking a panel port sets
   `aria-selected="true"` on the matching table row and moves focus to it.
3. PortTable renders one source chip per observation (e.g. "manual", "lldp") and the filter
   "Down" shows only rows with `state === "down"`.
4. Loading, error (Retry refetches), empty and no-observation states render as specified.
5. PortEditForm: VLAN 5000 shows an inline error and does not call `putPort`; valid submit calls
   `putPort(nodeId, "lan", 3, {...})` with only changed fields, then the drawer reloads ports.
6. PoE field hidden for non-PoE ports; "Clear manual" only with a manual source, calls `deletePort`.
7. In read-only (share) mode no Edit buttons or form are rendered.
8. `npm run lint`, `npm test`, `npm run build`, and backend `pytest` all pass; bundle budget holds.
