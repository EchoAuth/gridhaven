# 29c Multi-select align and distribute

## Goal
Select several devices (shift-click or shift-drag box), then align or distribute them from a floating
toolbar. Undoable via the 29b history; never makes cards overlap. Frontend only, no API changes.

## Files
- NEW `frontend/src/canvas/align.ts`: pure functions with no React.
  - `type AlignOp = "left"|"center"|"right"|"top"|"middle"|"bottom"`
  - `type DistributeOp = "horizontal"|"vertical"`
  - `alignBoxes(sel: Box[], op: AlignOp, obstacles: Box[], grid?: number): Record<string,{x,y}> | null`
  - `distributeBoxes(sel: Box[], op: DistributeOp, obstacles: Box[], grid?: number): Record<string,{x,y}> | null`
  - `fitZone(zone: Box, children: Box[], pad = 24): {w,h} | null`. Returns a size only when the zone must grow.
  - Reuse `Box` from `snapGuides.ts`. Coordinates are parent-relative, the same space as `node.position`.
- NEW `frontend/src/canvas/align.test.ts`; NEW `frontend/src/canvas/AlignToolbar.tsx`: uses `NodeToolbar` from `@xyflow/react` with
  `nodeId={selectedDeviceIds}`, `position={Position.Top}`, and is visible when 2 or more devices are selected.
- Add 8 original SVG icons to `frontend/src/icons/nav.tsx`: align-left/center/right/top/middle/bottom and
  distribute-h/v. Use a 16 px grid, 1.5 px stroke and `currentColor`.
- Change `pages/CanvasView.tsx` (selection, toolbar, history), `canvas/flow.css` (toolbar, selected
  cards), `pages/CanvasView.test.tsx` (integration tests).

## Behaviour
- ReactFlow props: `multiSelectionKeyCode={["Shift","Meta","Control"]}`, `selectionKeyCode="Shift"`,
  `selectionMode={SelectionMode.Full}`. Read-only and share views keep selection but hide the toolbar.
- Selection set = selected nodes with `type === "device"`. Zones are ignored.
- Shift-clicking a device toggles its selection and does NOT open the editor panel. A plain click keeps
  today's behaviour. Esc clears the selection.
- Align: every box moves to the shared edge or centre of the selection bounding box (left = min x,
  center = bbox centre x, and so on).
- Distribute needs 3 or more boxes. The first and last boxes (sorted by centre on that axis) stay put and
  the gaps between neighbouring edges become equal. If the equal gap would be under 16 px, use 16 px
  starting from the first box.
- No overlap: after align, walk the moved boxes in order along the perpendicular axis and push each one
  until it is 16 px clear of selected boxes already placed and of every obstacle. Obstacles are the
  sibling devices that are not selected. If a box still collides after 50 pushes, return `null`.
- Positions are rounded to whole pixels, or to `GRID` (8) when `useSnapEnabled()` is true.
- All selected devices must share one `parentId` (top level counts as one parent). If they do not, every
  button is disabled with the title "Select devices in one zone".
- If the result goes past the parent zone, grow the zone with `fitZone`, using 24 px padding. The zone
  size is part of the snapshot, so undo restores it.
- On apply: call `record()` first, then `setNodes`, `setDirty(true)` and `setSaved(false)`. One click is
  one history entry. If the result equals the current layout, call `popHistory()`. If the result is
  `null`, show the existing canvas notice "Can't align without overlapping cards" and change nothing.

## UI (taste-skill rules)
- Screen: `/canvas/:id`. Toolbar: a compact row of icon buttons, 32 px hit targets (28 px icon box), with a divider between the
  align and distribute groups. Use the surface token, a 1 px border token and a small radius. No glass,
  no gradients, no drop-shadow bloom beyond the existing card shadow token.
- Every button has an `aria-label` and a `title`, for example "Align left". The toolbar has
  `role="toolbar"`, `aria-label="Arrange selection"` and arrow-key roving focus.
- States: hidden with fewer than 2 devices. Distribute is disabled with fewer than 3 (title "Select 3 or
  more"). Disabled for mixed parents. Error uses the notice above. No loading state, because the action
  is synchronous.
- Selected cards get a 2 px accent focus-ring style outline that works in all 7 themes and is distinct
  from the status halo.
- At 390 px the toolbar wraps to two rows, no horizontal page scroll. No position transitions.

## Acceptance criteria
1. `align.test.ts` covers:
   - each of the 6 align ops on 3 boxes
   - distribute h and v with equal gaps (to within 1 px)
   - distribute with too little room falls back to 16 px gaps
   - align-left on boxes stacked at the same y gives no overlaps (pairwise check)
   - an obstacle in the way is cleared
   - an impossible case returns `null`
   - grid rounding
   - `fitZone` grows only when needed
2. `CanvasView.test.tsx`:
   - shift-click two devices and the toolbar appears with 8 buttons
   - "Align left" makes the x values equal
   - Ctrl+Z restores the old positions and Ctrl+Shift+Z re-applies them
   - distribute is disabled with 2 selected
   - shift-click does not open the editor panel
   - the toolbar is absent in read-only mode
3. `npm run lint`, `npm run typecheck`, `npx vitest run` and `npm run build` pass, and so does the bundle
   budget check.
4. `npm run check:layout` and `npm run check:layout:ortho` still exit 0 against the real backend.
5. Manual or Playwright check: box-select 3 demo devices, then distribute horizontally, then Save layout.
   The positions persist after a reload.
