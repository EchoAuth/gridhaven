# 29a Snap-to-grid and alignment guides

## Goal
Dragging a device on `/canvas/:id` snaps to an 8 px grid (toggleable) and shows thin alignment
guides when its left/centre/right or top/middle/bottom lines up with another visible device,
snapping onto that line. Frontend only, no backend or migration changes.

## Files
- NEW `frontend/src/canvas/snapGuides.ts` (pure, no React):
  - `type Box = { id: string; x: number; y: number; w: number; h: number }` (absolute flow coords)
  - `type Guide = { axis: "x" | "y"; pos: number; from: number; to: number }` (segment spanning both boxes)
  - `snapDrag(moving: Box, others: Box[], opts: { grid: number | null; threshold: number }): { x: number; y: number; guides: Guide[] }`
    - x and y handled independently. Candidates on x: moving left/centre/right vs each other's
      left/centre/right; nearest within `threshold` wins, ties go to the smaller id order. Same on y.
    - Guide snap beats grid snap on that axis; if no guide on an axis and `grid` set, round to grid.
    - At most one guide per axis. `others` never includes `moving.id`.
  - `snapEnabled()` / `setSnapEnabled(b)` / `useSnapEnabled()` backed by localStorage key
    `gridhaven.snap` (default on, "0"/"1"), same event pattern as `canvas/linkStyle.ts`.
- NEW `frontend/src/canvas/snapGuides.test.ts`.
- NEW `frontend/src/canvas/AlignmentGuides.tsx`: renders guides inside `<ViewportPortal>` from
  `@xyflow/react` as absolutely positioned 1 px lines, `pointer-events: none`, `aria-hidden`.
- `frontend/src/canvas/flow.css`: `.align-guide` using `var(--accent)` at 1 px; no new colours.
- `frontend/src/pages/CanvasView.tsx` (already 1254 lines: keep additions thin, all math in snapGuides.ts):
  - In `handleNodesChange`, for a single `position` change with `dragging: true` on a `device`
    node: build `moving` from `getInternalNode(id).internals.positionAbsolute` + measured size,
    `others` = visible devices (skip children of collapsed zones and the dragged node), threshold
    `6 / getZoom()`. Convert the snapped absolute position back to parent-relative (subtract the
    parent zone's absolute position) before passing the change on. Store guides in state.
  - Clear guides on drag stop and when more than one node moves (multi-drag: grid snap only).
  - Zones dragging: grid snap only, no guides.
  - Toolbar: "Snap" toggle button next to "Labels", same classes, `aria-pressed`,
    `aria-keyshortcuts="#"`, title "Snap to grid (#)", hidden in read-only/share view.
  - Hotkey `#` toggles snap (not in read-only); palette entry "Canvas: Toggle snap to grid", hint "#".
- `frontend/src/pages/CanvasView.test.tsx`: tests listed below.

## Acceptance criteria
1. `snapDrag` unit tests: left-edge match within threshold snaps x and returns one x guide;
   centre match; right-to-left match; outside threshold with grid 8 rounds to multiple of 8;
   grid `null` and no match returns input unchanged with no guides; guide beats grid; two
   candidates picks the nearest; x and y snap independently; guide `from`/`to` span both boxes.
2. Snap preference: default true, toggle persists to localStorage, unreadable storage falls back to true.
3. CanvasView test: Snap button exists with `aria-pressed="true"`, pressing `#` flips it, not rendered in read-only.
4. A device inside a zone snaps correctly (test the relative/absolute conversion as a pure helper
   `toRelative(abs, parentAbs)` in snapGuides.ts).
5. No layout regressions: `npm run check:layout` and `npm run check:layout:ortho` exit 0 against the
   real backend with the demo seed.
6. `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, bundle check pass; backend
   `ruff check`, `ruff format --check`, `pytest` unchanged and green.

## UI states and taste rules
- Screen: canvas view toolbar + canvas while dragging. Empty canvas: Snap button disabled like Labels.
  Loading/error: unchanged (no new fetches).
- taste-skill: guides are hairline 1 px in the theme accent, no glow, no animation; only visible
  during drag. Toggle reuses the existing secondary button style, no new icon set, no emoji.
  Must read correctly in all 7 themes (accent token only) and at 390 px the toolbar must still
  wrap without horizontal page scroll.

## Commit
`feat: 29a Snap-to-grid and alignment guides`
