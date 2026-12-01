# 26d3 Canvas edge labels: hidden by default, placed without overlap

## Goal
Finish edge labels per BRIEF "Canvas layout": hidden by default, shown on hover/selection or with the
Labels toggle (`t`, persisted), and a rendered label never overlaps a device card or another label.
Partial code exists (`src/canvas/edgeLabels.ts`, `LabelsContext.ts`, `LinkEdge.tsx`, `CanvasView.tsx`
`displayEdges`, `check-layout.mjs --labels`). Known defects to fix:
- `CanvasView` estimates width as `16 + 7 * text.length` with a fixed `"1000M"` placeholder for speed and
  ignores the 12 px glyph and gap, so rendered pills can be wider than the planned box.
- Placement runs only when the toggle is on, so a hovered/selected label sits on the raw midpoint and
  can cover a node.
- `--labels` can pass with 0 pills; it never checks hidden-at-rest, persistence or hover.

## Files to change (frontend only; no backend or API changes)
- `frontend/src/canvas/edgeLabels.ts`: add and export
  `labelSize(label: string, speed: string): { w: number; h: number }`, with h = 20 and
  w = 8 + 12 (glyph) + (label ? 4 + 7*label.length : 0) + (speed ? 4 + 7*speed.length : 0) + 8, capped at 160.
  Keep `placeLabels` as is (sorted by id, midpoint then +/-(h+4)*k for k = 1..4, null if no free spot).
- `frontend/src/canvas/LinkEdge.tsx`: give the pill an explicit `width`/`height` from `labelSize` with
  `box-sizing: border-box`. The label span gets `overflow:hidden; text-overflow:ellipsis; white-space:nowrap`
  so the rendered box always equals the planned box. Position: use `data.labelPos` when it is non-null,
  otherwise the route midpoint. Visibility: `selected || hovered || (showLabels && labelPos !== null)`.
  Keep the `title` attribute with the full text so truncated labels stay readable.
- `frontend/src/canvas/LinkEdge.tsx` `formatSpeed`: also handle 2500 -> "2.5G", and any value >= 1000 that
  divides evenly -> `${v/1000}G`. Covered by tests.
- `frontend/src/pages/CanvasView.tsx` `displayEdges`: always compute placement (not only when the
  toggle is on), using `labelSize(label, formatSpeed(speed))`. Recompute when node measurements arrive:
  depend on `useNodesInitialized()` as well as `nodes`/`edges`. Obstacles stay device-card rects.
- `frontend/src/canvas/flow.css`: `.flow-pill` adds `box-sizing: border-box; overflow: hidden`.
- Toolbar "Labels" button (already at ~line 750): keep `aria-pressed`, add tooltip/`title` "Labels (T)".
- `frontend/scripts/check-layout.mjs` `--labels` block, in this order:
  1. Before pressing `t`: assert 0 `.flow-pill` (rule `label at rest`).
  2. Hover the first `.react-flow__edge` path's midpoint: assert exactly 1 pill, then move the mouse away
     (rule `label on hover`).
  3. Press `t`: pills must number >= 1 and equal links with a label or speed minus the placements that
     came back null. Read the null count from `data-label-unplaced="<n>"`, which CanvasView puts on the
     `.react-flow` wrapper. Rules `label count` and `label on node` (pill rect vs every
     `.react-flow__node-device` rect) and `labels overlap` (pairwise).
  4. Reload the page: pills are still visible, so the toggle persisted (rule `label persist`). Save
     `docs/screenshots/canvas-labels.png`, then press `t` and reload so the default screenshot shows no labels.
- Tests: `src/canvas/edgeLabels.test.ts` (labelSize values, cap at 160) and `LinkEdge.test.tsx`
  (explicit pill width equals labelSize, uses labelPos when present and the midpoint when null,
  hover shows the pill, formatSpeed cases 72->"72M", 1000->"1G", 2500->"2.5G", 10000->"10G").

## UI states
- Canvas empty: no edges, so no labels; the toggle still works and persists.
- Loading: no pills are rendered until the nodes are measured (no flash of mid-placed labels).
- Error: unchanged canvas error state; the label code must not throw when measurements are missing.
- Read-only share view: labels follow the same rules; the toggle works but does not write to the server.

## Taste-skill rules
4/8 spacing rhythm, labels in 12 px muted text with mono tabular numerals for speed, theme tokens
only (no raw hex), calm by default (nothing shown at rest), motion 120 ms fade honouring
prefers-reduced-motion, pressed state visible on the toggle, keyboard parity (`t`, palette entry).

## Acceptance criteria
1. `cd frontend && npm run lint && npm run typecheck && npm test && npm run build` pass.
2. `cd backend && ruff check . && ruff format --check . && pytest` pass (no backend changes expected).
3. With the demo seed and real backend, `npm run check:layout -- --labels` exits 0, prints
   "N labels checked" with N >= 8, and reports no `label at rest`, `label on hover`, `label count`,
   `label on node`, `labels overlap` or `label persist` offenders. Earlier rules still pass.
4. `npm run check:layout` without flags still exits 0, and `canvas-layout-after.png` shows no labels.
5. `docs/screenshots/canvas-labels.png` exists and shows the demo with labels on and none overlapping.
6. The localStorage key `gridhaven.canvas.labels` is "1"/"0"; a missing or throwing storage defaults to off.
