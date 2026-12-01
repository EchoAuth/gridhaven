# Floor plans UI (33a4)

## Goal
A `/floor-plans` screen that lists the floor plans of a canvas and shows one plan as its uploaded image
with pins for devices and racks. Pins can be placed by dragging, show a status dot, and open the device
drawer when clicked. The backend and typed client already exist: `api.listFloorPlans/getFloorPlan/createFloorPlan/
updateFloorPlan/deleteFloorPlan/uploadFloorPlanImage/deleteFloorPlanImage/floorPlanImageUrl/createFloorPin/
updateFloorPin/deleteFloorPin`, with types `FloorPlan`, `FloorPin` and friends in `frontend/src/api/types.ts`.
The contract is in `docs/api.md` under "Floor plans". This milestone has no backend changes.

## Files
- Create `frontend/src/pages/FloorPlans.tsx` (list and detail), `frontend/src/pages/FloorPlanForm.tsx`
  (name required, notes), `frontend/src/floorplans/FloorPlanViewer.tsx` (image and absolutely positioned pins),
  `frontend/src/floorplans/geometry.ts` (pure helpers), `frontend/src/floorplans/fixtures.ts`, `frontend/src/floorplans/floorplans.css`.
- Tests: `frontend/src/pages/FloorPlans.test.tsx`, `frontend/src/floorplans/geometry.test.ts`,
  `frontend/src/floorplans/FloorPlanViewer.test.tsx`.
- Change `frontend/src/routes.tsx`: add `floor-plans` and `floor-plans/:id` to both `appChildren` and
  `shareChildren`, lazy-loaded like Racks.
- Change `frontend/src/app/AppShell.tsx`: sidebar entry "Floor plans" after "Racks", and palette commands
  `floorplans:go` "Go to Floor plans" and `floorplans:new` "New floor plan" (`/floor-plans?new=1`). Update the AppShell tests.
- Change `frontend/src/icons/nav.tsx`: add a new original `FloorPlanIcon` in the same stroke style as its siblings.
- Change `frontend/src/test/a11y.test.tsx`: add `/floor-plans`.

## geometry.ts (pure, unit-tested)
- `toFraction(clientX, clientY, rect: {left,top,width,height}) -> {x,y}`, clamped to 0..1 and rounded to 4 decimals.
- `toPercent(pin) -> {left: string, top: string}`, for example `"25%"`.
- `nudge({x,y}, dx, dy, step=0.01) -> {x,y}`, clamped to 0..1.
- `unpinned(nodes, racks, pins) -> {nodes, racks}`: the targets not yet pinned on this plan.

## Behaviour
- Canvas picker at the top (`?canvas=<id>`, defaulting to the first canvas), using the same pattern as `Racks.tsx`.
- List: one row per plan with name, pin count, "Image" or "No image" text, and updated date. A row opens `/floor-plans/:id`.
- Detail header: name, Edit, Delete (with a confirm dialog), Upload image (file input that accepts
  `image/png,image/jpeg,image/svg+xml`; reject client-side above 10 MB with a message), and Remove image (with confirm).
- Viewer: an `<img src={api.floorPlanImageUrl(plan)}>` scaled to fit the panel width, keeping its aspect
  ratio from `image_width/height` (fallback is the image's natural size). Pins are buttons positioned at `x/y`
  percentages. Each pin shows the node type icon (`frontend/src/icons/nodes.tsx`) or `RackIcon`, a label, and
  a status dot. Status uses `statusMap.ts` and the same tokens as the canvas, and is always paired with a text
  label or `aria-label` ("up", "down", "unknown", "no checks"), so it never relies on colour alone.
- Side tray "Not on this plan": the result of `unpinned` for canvas nodes (`api` canvas detail) and racks
  (`api.listRacks`). Dragging a tray item onto the image calls `createFloorPin` with `toFraction` of the drop
  point. The keyboard alternative is "Place" on an item, which places the pin at the centre (0.5, 0.5) and then
  selects it.
- Selected pin: Arrow keys nudge it by 0.01 (Shift for 0.05) and save with `updateFloorPin` once on keyup or
  blur. Dragging a pin also moves it and saves on drop. Escape deselects. Only update the UI after the server
  returns 2xx. After any error, show the server `detail` (409, 413, 415, 422) as an alert banner and refetch the plan.
- Clicking a node pin opens a popover with Open on map (`/canvas/{canvas_id}?node={node_id}`), Edit label,
  and Remove pin (with confirm). Clicking a rack pin offers Open rack (`/racks/{rack_id}`) and Remove pin.
- Live status: refresh pin status from the existing `useLiveStatus` hook when it is available. Otherwise refetch on focus.
- Share view (read-only): routes work, the image loads through `floorPlanImageUrl`, pins open links, and every
  mutating control (upload, tray, drag, edit, delete) is hidden.

## States
- Empty (no plans on the canvas): one sentence explaining what floor plans are for, plus a "New floor plan"
  button. No illustration.
- Plan without an image: a dashed drop zone with "Upload a PNG, JPEG or SVG". Pins are hidden until an image exists.
- Loading: skeleton rows or panel with no layout shift. Error: message and Retry. `/floor-plans/:id` 404:
  "Floor plan not found" with a link back to the list. Image load failure: an inline notice in the panel.

## Taste rules
Calm, dense ops console: theme tokens only (no hard-coded colours), one accent, and tabular numerals for counts.
Use the 4/8 px rhythm, the existing radius scale and button pair, visible focus rings, an accessible name on
every icon button, no emoji, and no gradients or glass. Pins must be at least 24 px hit targets. At 390 px the
tray stacks under the viewer, the viewer scrolls inside its own panel, and the page never scrolls horizontally.

## Acceptance
1. `cd frontend && npm run lint && npm run typecheck && npx vitest run && npm run build` pass, and
   `cd backend && ruff check . && pytest -q` still pass.
2. geometry.test.ts covers clamping in toFraction and nudge, percent output, and unpinned filtering of nodes and racks.
3. FloorPlans.test.tsx (with mocked api) covers: empty state, loading, error with Retry, the list row, creating a
   plan, uploading a file (calls `uploadFloorPlanImage`), "Place" calling `createFloorPin` with `{node_id, x:0.5, y:0.5}`,
   ArrowRight on a selected pin calling `updateFloorPin` with x+0.01, a 409 detail shown in the banner, remove-pin
   confirm, and the 404 state.
4. FloorPlanViewer.test.tsx checks that pins render at the right percentages, that the status label is present, and
   that a node pin popover links to `/canvas/{id}?node={node_id}`.
5. The sidebar has "Floor plans", the palette has "Go to Floor plans" and "New floor plan", and the AppShell tests pass.
6. The a11y test covers `/floor-plans` with no violations. In share mode no mutating controls render (test).
7. Do not commit, push or touch git; the loop commits after validation.
