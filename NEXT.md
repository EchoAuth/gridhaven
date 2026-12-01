# Canvas handles and link stroke: rendered verification (26d1b)

## Goal
Show in the real rendered UI that the 26d1a handle and stroke code works. Code and unit gates
already pass. This milestone makes `npm run check:layout` (Playwright against the real backend)
exit 0, adds a share-view check, and regenerates the "after" screenshot. Change only the code
needed to make the rendered checks pass. Do not start routing (26d2) or label work (26d3).

## Files
- `frontend/scripts/check-layout.mjs`: keep the existing "visible handle" rules (0 handles with
  opacity > 0 at rest, exactly 2 at opacity 1 on the hovered device). Add these rules:
  - `arrowhead`: count of `.react-flow__edge path[marker-end], .react-flow__edge path[marker-start]`
    with a non-empty marker attribute. Must be 0.
  - `edge stroke`: every `.react-flow__edge-path` has a computed `stroke-width` of `1.5px`.
  - `edge direction`: for each edge path, parse the first `M x,y` and the last point from its `d`.
    The start y must be >= the source node's bottom minus 6 px, and the end y must be <= the target
    node's top plus 6 px. Use flow coordinates from the API detail plus the rendered node size, or
    compare screen rects via `getBoundingClientRect` on the path endpoints with `getPointAtLength`.
  - `edges above nodes`: the max computed z-index of `.react-flow__edges` / edge `svg` must be
    lower than the min z-index of `.react-flow__node-device`. Alternatively, use
    `document.elementFromPoint` at each device centre, which must resolve inside that device.
  - `share handle`: `POST /api/share` with `page.request` to read `key`, open
    `${BASE}/share/${key}/canvas/${id}` in a fresh context with no session cookie, hover the
    first device, and expect 0 `.flow-handle` with opacity > 0. Then `DELETE /api/share`.
- `frontend/src/canvas/flow.css`, `frontend/src/pages/canvas-view.css`,
  `frontend/src/canvas/DeviceNode.tsx`, the edge component(s) in `frontend/src/canvas/`, and
  `frontend/src/pages/CanvasView.tsx` / `ShareView.tsx`: fix whatever the new rules flag. Likely
  issues are a CSS rule with higher specificity overriding `opacity: 0`, the xyflow default
  `markerEnd`, `elevateEdgesOnSelect`, or `zIndex` on edges. The share view must pass
  `nodesConnectable={false}` so the handles have no `.connectable` class.
- `docs/screenshots/canvas-layout-after.png`: regenerate it with `npm run check:layout`. The PNG must
  show no handle dots, bottom-to-top bezier links, no arrowheads, and edges behind the cards.
- `frontend/src/canvas/*.test.ts(x)`: add a vitest that the share view renders with
  `nodesConnectable` false, if no such test exists yet.

## Acceptance criteria
1. `cd frontend && npm run build && npm run check:layout` exits 0, prints `layout ok`, and has no
   offenders for any rule, including the existing overlap and device-count rules.
2. Temporarily setting `opacity: 1` on `.flow-handle.react-flow__handle` makes check:layout exit 1
   with a `visible handle` offender. Revert the change afterwards, and say in the commit body that
   you ran this test.
3. Adding `markerEnd` to an edge makes the `arrowhead` rule fail. Revert this too.
4. The `share handle` rule passes, and the share link is disabled again after the run.
5. `docs/screenshots/canvas-layout-after.png` is updated in the commit. Inspect it by eye: no dots
   at rest, links leave the parent bottom and enter the child top, and the stroke is uniform.
6. `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, and backend `ruff check`,
   `ruff format --check` and `pytest` are all green.
7. Commit with the message `feat: Canvas handles and link stroke: rendered verification (26d1b)`.

## UI states and taste rules
- Screens: `/canvas/:id` (editable) and `/share/:key/canvas/:id` (read-only).
- At rest, links and cards only, with no affordance dots. On hover of an editable device, two
  8 px handles fade in over 120 ms (none with reduced motion). During a connect drag, all
  connectable handles show. In the share view, handles never show.
- Empty canvas: check:layout uses the demo seed, so it is not exercised here. Do not regress the
  existing empty, loading and error states of CanvasView.
- Taste rules: hide affordances until intent, which means no visual noise at rest. Use one stroke
  weight (1.5 px), with colour carrying the kind. No decorative arrowheads, because direction is
  shown by top-to-bottom hierarchy. Content (cards) sits above connectors (edges).
