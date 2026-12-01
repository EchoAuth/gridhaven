# Racks UI (33a2)

## Goal
A `/racks` screen to list racks of a canvas and show one rack as a front/rear U elevation with mounted
devices, empty slots, mount/move/unmount and a power bar. Backend and typed client already exist
(`api.listRacks/getRack/createRack/updateRack/deleteRack/mountRackUnit/updateRackUnit/unmountRackUnit`,
types `Rack`, `RackUnit`, `RackFace` in `frontend/src/api/types.ts`; contract in `docs/api.md` "Racks").
No backend changes in this milestone.

## Resume state (uncommitted work from an interrupted session; review, keep and finish)
Already present: `racks/elevation.ts` + `elevation.test.ts`, `racks/fixtures.ts`, `racks/RackElevation.tsx`,
`racks/MountForm.tsx`, `pages/RackForm.tsx`, `RackIcon` in `icons/nav.tsx`, `?node=` in CanvasView + test.
Still missing: `pages/Racks.tsx`, `racks/racks.css`, `Racks.test.tsx`, `RackElevation.test.tsx`,
routes, AppShell sidebar/palette entries + tests, a11y check for `/racks`.

## Files
- Create `frontend/src/pages/Racks.tsx` (list + detail), `frontend/src/pages/RackForm.tsx`
  (create/edit rack: name, location, height_u 1..60 default 42, power_budget_w optional, notes),
  `frontend/src/racks/RackElevation.tsx` (pure SVG/HTML elevation), `frontend/src/racks/MountForm.tsx`,
  `frontend/src/racks/elevation.ts` (pure helpers), `frontend/src/racks/racks.css`.
- Tests: `frontend/src/pages/Racks.test.tsx`, `frontend/src/racks/elevation.test.ts`,
  `frontend/src/racks/RackElevation.test.tsx`.
- Change `frontend/src/routes.tsx` (`racks`, `racks/:id`), `frontend/src/app/AppShell.tsx` (sidebar
  entry "Racks" after Health, palette commands `racks:go` "Go to Racks" and `racks:new` "New rack"),
  `frontend/src/icons/nav.tsx` (new original `RackIcon`, same stroke style as siblings).
- Change `frontend/src/pages/CanvasView.tsx`: read `?node=<id>` once after load and open that node's
  drawer (`setPanel({ mode: "node", id })`), ignore unknown ids.

## Behaviour
- Canvas picker at the top (`?canvas=<id>`, default first canvas), same pattern as `Health.tsx`.
- List: rows with name, location, `used_u/height_u` U, power `draw / budget W` (tabular numerals),
  over-budget marked with text "Over budget" plus an icon, not colour alone. Row opens `/racks/:id`.
- Detail: header (name, location, edit, delete with confirm dialog), Front/Rear segmented toggle,
  elevation, power bar, notes. U numbers on the left, U1 at the bottom, top U at the top.
- Each mounted unit spans `height_u` rows at `position_u`, shows a small faceplate (node type icon from
  `frontend/src/icons/nodes.tsx`, `node_label`, `height_u`U, draw W). Clicking it opens a popover with
  Open on map (`/canvas/{canvas_id}?node={node_id}`), Move, Change face, Set draw, Unmount (confirm).
- Empty slot rows are buttons "Mount at U<n>" opening `MountForm` (device select of canvas nodes not
  mounted in any rack of this canvas, height optional = model default, face, power draw W).
- Move: keyboard and pointer. Select a unit then ArrowUp/ArrowDown moves by 1U via `updateRackUnit`;
  dragging a unit onto an empty U also moves it. Optimistic only after server 2xx.
- Server 409/422 `detail` is shown inline in the form or as an alert banner above the elevation; the
  elevation is never left in an invalid state (refetch rack after any error).
- Power bar: width = draw/budget capped at 100 %, label `draw W of budget W`; no budget -> `draw W, no budget set`.

## elevation.ts (pure, unit-tested)
- `rows(rack, face) -> Array<{u:number, unit?:RackUnit, start:boolean}>` top-down from height_u to 1.
- `canPlace(rack, face, heightU, positionU, ignoreUnitId?) -> boolean` (bounds + overlap, same rules as backend).
- `freeStarts(rack, face, heightU) -> number[]`.

## States
- Empty (no racks on canvas): one sentence on what racks are for and a "New rack" button; no illustration.
- Empty rack: elevation with all slots empty and a hint "Pick a U to mount a device".
- Loading: skeleton rows (reuse `PageLoading` pattern), no layout shift. Error: message + Retry.
- Not found `/racks/:id` 404: "Rack not found" with link back to `/racks`.
- Share view (read-only): routes work, all mutating controls hidden.

## Taste rules
Calm dense ops console: theme tokens only (no hard-coded colours), one accent, tabular numerals for U,
W and counts, 4/8 px rhythm, one radius scale and one button pair as elsewhere, visible focus rings,
every icon button named, status never colour-only, no emoji, no gradients/glass. At 390 px: list
becomes stacked rows, elevation scrolls vertically inside its own panel, no horizontal page scroll.

## Acceptance
1. `cd frontend && npm run lint && npm run typecheck && npx vitest run && npm run build` pass;
   `cd backend && ruff check . && pytest -q` still pass.
2. elevation.test.ts covers rows order, multi-U spans, front/rear independence, canPlace bounds and overlap, freeStarts.
3. Racks.test.tsx (mocked api): empty state, loading, error+Retry, list renders draw/budget and
   "Over budget", create rack, mount at an empty U calls `mountRackUnit` with `{node_id, position_u, face}`,
   ArrowUp on a selected unit calls `updateRackUnit` with `position_u+1`, 422 detail shown, unmount confirm.
4. Sidebar has "Racks"; palette contains "Go to Racks" and "New rack"; AppShell tests updated.
5. Visiting `/canvas/1?node=<id>` opens that node's drawer (CanvasView test).
6. Existing axe-style a11y checks extended to `/racks` with no violations; no horizontal scroll at 390 px.
