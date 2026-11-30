# Canvas interactions: connect, zone membership, canvas switcher (6b)

## Goal
On `/canvas/:id`: dragging from a source handle to a target handle creates a link via the API; dropping a
device inside or outside a zone changes its zone membership (persisted by the existing explicit Save layout);
a canvas switcher in the top bar jumps between canvases. Nothing saves behind the user's back except link
creation, which is itself an explicit user gesture.

## Backend (`backend/gridhaven/`)
- `schemas/canvas.py`: `LayoutNode` gains `zone_id: int | None = None`. Omitted field = leave unchanged;
  explicit `null` = remove from zone. Use `"zone_id" in item.model_fields_set` to tell them apart.
- `api/canvases.py` `put_layout`: validate every sent `zone_id` belongs to this canvas (else 422 listing
  `unknown zone ids for this canvas: [...]`, merged with existing messages); apply it. `_layout()` now
  returns `zone_id` for each node.
- `tests/test_api_canvases.py`: add tests: (a) PUT with `zone_id` moves node into zone, GET layout and
  GET node reflect it; (b) explicit `null` clears it; (c) omitted leaves it unchanged; (d) zone from another
  canvas -> 422, nothing changed.

## Frontend (`frontend/src/`)
- `api/types.ts`: `Layout.nodes` items get `zone_id?: number | null`.
- `canvas/toFlow.ts` `fromFlowPositions`: emit `zone_id` for every device (parent `z-<id>` -> number, none -> null).
- `canvas/zoneDrop.ts` (new, pure): `reparentOnDrop(nodes, draggedId): nodes | null`. Uses the dragged
  device's absolute centre (position + parent position + measured size / 2). Finds the smallest zone whose
  rect contains the centre. If target differs from current `parentId`: return new array with `parentId`
  set/removed and `position` converted to be relative to the new parent (or absolute), keeping the device
  visually still. Child devices must appear after their parent zone in the array (xyflow requirement).
  Returns `null` when nothing changes.
- `pages/CanvasView.tsx`:
  - Use `useEdgesState` seeded from `initial.edges`. `onConnect`: ignore self-connections; ignore if an
    edge with the same source/target pair (either direction) exists; else `api.links.create(canvasId,
    { source_id, target_id, kind: "ethernet" })`, append the returned link as an edge (reuse the mapping
    in `toFlow`, extract a `linkToEdge(link)` helper). While pending, render nothing extra; on error show
    the message in the existing `canvas-bar__error` alert (do not touch the dirty flag).
  - `onNodeDragStop`: for device nodes call `reparentOnDrop`; if it returns nodes, `setNodes` and mark dirty.
  - `isValidConnection`: reject self and duplicates (same rule as above) so the handle shows refusal.
- `app/CanvasSwitcher.tsx` (new): native `<select>` labelled "Canvas" (visually hidden label) listing
  `api.canvases.list()` names; value = current id; change navigates to `/canvas/<id>` (the existing
  `useBlocker` guard handles unsaved changes). States: loading = disabled select with one option
  "Loading…"; error = hidden entirely (name span still shows); 1 canvas = still rendered, disabled.
  Rendered inside `canvas-bar` in `CanvasView`, replacing the plain name span on widths >= 640 px; below
  that keep the name span and hide the select (CSS in `pages/canvas-view.css`).
- Edit the empty-state copy only if it mentions this milestone; leave otherwise.

## Tests (vitest)
- `canvas/zoneDrop.test.ts`: into zone, out of zone, zone to zone, nested/overlapping picks smallest,
  no change returns null, position keeps absolute coordinates, parent ordering preserved.
- `canvas/toFlow.test.ts` / `layout.test.ts`: `zone_id` emitted (number and null).
- `pages/CanvasView.test.tsx`: connect calls `api.links.create` with correct ids and adds an edge;
  duplicate connect makes no call; API failure shows `role="alert"` text.
- `app/CanvasSwitcher.test.tsx`: lists canvases, change navigates, loading disabled, single canvas disabled.

## Design (taste-skill rules)
Tool-like, dense: switcher uses existing token colours, 32 px height matching `.btn`, Geist body font, no
custom dropdown chrome beyond a token-coloured chevron; visible focus ring from tokens. Handles: on hover
grow to 10 px and use the accent; valid target handle uses accent, invalid stays `--line`. Zone under a
dragged device gets a 1 px accent outline (via a `data-drop-target` attribute set during `onNodeDrag`).
No new colours, no emoji, no shadows beyond existing tokens.

## Acceptance criteria
1. `ruff check`, `ruff format --check`, `pytest` green; new backend tests pass.
2. `npm run lint`, `typecheck`, `test`, `build` green; new vitest files pass.
3. Manual/API: PUT layout with `{"id":N,"x":..,"y":..,"zone_id":Z}` then GET `/api/nodes/N` shows `zone_id: Z`.
4. In the browser on the demo canvas: drag handle to handle -> link appears and survives reload; drag a
   device out of a zone -> "Unsaved changes" -> Save -> reload keeps it outside the zone.
5. Switcher changes route to another canvas; with unsaved changes the confirm dialog appears first.
6. No files under `.github/`. Commit title: `feat: canvas connect, zone drop and canvas switcher (6b)`.
