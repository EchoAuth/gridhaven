# 31d2 Cabling UI

## Goal
Let users cable port to port from the device drawer: drag (or click-click) from a port on this
device's front panel to a port on a second device's panel, list and delete the node's cables, and
show the traced path in a port row. Frontend only; the backend (31d1) is done. Use the existing
client `api.listCables/createCable/deleteCable/traceCable` and types `Cable`, `CableCreate`,
`CableEnd`, `CableTrace` in `frontend/src/api/`. Do not change backend code.

## Files
- `frontend/src/models/FrontPanel.tsx`: add optional `onPortPointerDown?(key, e)` and
  `onPortPointerUp?(key, e)`, plus `data-port-key="<group>:<number>"` on every port element so a drop
  target can be found with `document.elementFromPoint(...).closest("[data-port-key]")`. Optional
  `busyKeys?: Set<string>` adds class `fp-port--cabled` (already cabled, not a valid drop target).
- `frontend/src/cables/useCables.ts` (new): `useCables(canvasId)` returning
  `{ state: loading | error{message} | ready{data: Cable[]}, retry, reload }`, stale responses ignored.
- `frontend/src/cables/CableComposer.tsx` (new), replaces the drawer's `AddCable` form when both
  devices have a `model_slug`. Props `{ node, canvasId, nodes, cables, onCreated(cable), onCancel }`.
  Layout: this device's compact FrontPanel on top, a searchable device picker (name or IP, excludes
  this node, only nodes with `model_slug`), then the picked device's compact FrontPanel below.
  Interaction: pointerdown on port A starts a drag; a straight SVG line overlay (absolute, pointer-events
  none) follows the pointer; pointerup on a port of the other panel selects end B. Click-click works
  too (click A highlights it, click B completes); Escape cancels. When an end is on a patch panel,
  show a Front/Rear segmented toggle for that end (default front). Before submit, show a summary row "sw-core lan:3 -> pp-1 front:12",
  optional label input (max 120), and a Create cable button. Submit calls
  `createCable(canvasId, {a, b, label})`. 409 shows "Port already cabled"; 422 shows `detail` inline.
- Devices without a model keep the old link-only form, renamed in the UI to "Link without ports"
  (move `AddCable` to `frontend/src/cables/LinkOnlyForm.tsx` unchanged otherwise).
- `frontend/src/cables/CableList.tsx` (new): drawer section "Cables" listing cables where either end
  is this node: "lan:3 -> nas-1 eth:1" (peer label is a button calling `onSelectPeer`), label, Delete
  (confirm inline: "Delete cable?" Yes / No) calling `deleteCable`. Hidden actions when readOnly.
- `frontend/src/cables/TracePath.tsx` (new): given `{nodeId, portKey}` calls `traceCable` and
  renders hops as a horizontal chip chain `node port (side)` with arrows; incomplete paths end in a
  muted "unterminated" chip. Shown under the selected row in `PortTable` via a "Trace" button
  (only when the row has a `cable` source).
- `frontend/src/cables/cables.css` (new), tokens only, no hard-coded colours.
- `frontend/src/canvas/DeviceDrawer.tsx`: wire composer, list and trace; add prop
  `onCablesChanged: () => void` called after create/delete; reload `usePorts` after both.
- `frontend/src/pages/CanvasView.tsx`: implement `onCablesChanged` by refetching
  `api.links.list(detail.id)` and reconciling edges (add new link ids, drop missing ones, keep
  existing edge objects and positions untouched). No full canvas reload.
- Tests: `cables/CableComposer.test.tsx`, `CableList.test.tsx`, `TracePath.test.tsx`, extend
  `DeviceDrawer.test.tsx`, `FrontPanel.test.tsx`, `CanvasView.test.tsx`.

## States
- Cables list: loading skeleton (`role="status"`, "Loading cables"); error `role="alert"`
  "Cables unavailable" + Retry; empty "No cables yet. Use Add cable to connect a port." (readOnly:
  "No cables").
- Composer: no peer picked -> second panel area shows "Pick a device to cable to"; no devices with a
  model on the canvas -> "No other device has a model. Assign one in Edit." Saving disables the
  button with "Creating...". Picked device model loading/error reuse the drawer's skeleton/Retry.
- Trace: loading inline "Tracing...", error inline with Retry.

## Taste-skill rules that apply
- Rule 2: works at 1440, 1024, 768, 390; at 390 panels scroll sideways inside their container,
  drag still works with touch (pointer events, `touch-action: none` on ports only).
- Rule 4: composer, list and trace align to the drawer section edges; 4/8 px rhythm.
- Rule 5: drag line and highlights use existing accent token; no animation when
  `prefers-reduced-motion`. Status never colour-only: selected/cabled ports also get an outline style.
- Rule 1: no captions under panels; one accent colour only.

## Acceptance criteria (vitest unless noted)
1. Composer: click port lan:3 on A, pick device B, click eth:1 on B -> `createCable` called with
   `{a:{node_id:A,port_key:"lan:3",side:"front"}, b:{node_id:B,port_key:"eth:1",side:"front"}}`.
2. Simulated pointerdown on A port and pointerup on a B port (mock `elementFromPoint`) does the same.
3. Patch panel end shows the Front/Rear toggle; choosing Rear sends `side:"rear"`.
4. 409 shows "Port already cabled" and keeps the selection; cabled ports carry `fp-port--cabled`.
5. CableList renders a cable of this node, Delete -> confirm -> `deleteCable(id)`, then
   `onCablesChanged` fires and ports reload; readOnly shows no Delete.
6. TracePath renders hops in order and an "unterminated" chip when `complete` is false.
7. CanvasView: after `onCablesChanged`, a new link from `links.list` appears as an edge and a
   removed one disappears, without refetching the canvas.
8. Empty/loading/error states above render as specified.
9. `npm run lint`, `npm test`, `npm run build`, backend `pytest` pass; bundle budget holds.
