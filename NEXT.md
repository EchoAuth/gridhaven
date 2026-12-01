# 26d2 Canvas link routing around nodes

## Goal
Links never cross a card. A pure router keeps the current bezier when it is clear. Otherwise it
detours the link around any device that is neither of the link's endpoints, using an orthogonal path
with rounded corners. This fixes the demo, where `core-sw` links pass through `ap-hall`. A new
check-layout rule proves the fix on the rendered page.

## Files
- NEW `frontend/src/canvas/routing.ts`: pure, no React or DOM imports.
- NEW `frontend/src/canvas/routing.test.ts`
- NEW `frontend/src/canvas/ObstaclesContext.ts`: `createContext<Map<string, Rect>>(new Map())`
  (flow node id to absolute rect of each measured device).
- CHANGE `frontend/src/canvas/LinkEdge.tsx`: build the path with `routeLink` instead of `getBezierPath`.
- CHANGE `frontend/src/pages/CanvasView.tsx`: build the obstacle map (same measured-rect code as
  `displayEdges`, lift it into one `useMemo`), wrap the flow in `ObstaclesContext.Provider`, and
  have label placement use `routeLink(...).mid` instead of the bezier midpoint.
- CHANGE `frontend/src/canvas/LinkEdge.test.tsx`: an edge with a blocking obstacle in context renders
  a path containing no `C` command (orthogonal). An edge with no obstacles still renders a bezier (`C`).
- CHANGE `frontend/scripts/check-layout.mjs`: add the `edge-through-node` rule.

## API (routing.ts)
```ts
export type Pt = { x: number; y: number };
export type Rect = { x: number; y: number; w: number; h: number };
export interface Route { path: string; mid: Pt; points: Pt[]; kind: "bezier" | "orthogonal" }
export const MARGIN = 8;   // obstacle inflation
export const RADIUS = 8;   // corner radius
export function routeLink(s: Pt, t: Pt, obstacles: Rect[]): Route;
export function segmentHitsRect(a: Pt, b: Pt, r: Rect): boolean;
export function bezierSamples(s: Pt, t: Pt, n?: number): Pt[]; // same curve as getBezierPath Bottom->Top
```
The algorithm runs in this order:
1. Build the bezier with the same control points as xyflow's `getBezierPath` for Bottom-to-Top,
   with curvature 0.25. Take 32 samples. If no sample falls inside any obstacle inflated by MARGIN,
   return it with `kind:"bezier"`. The path string must equal `getBezierPath`'s output.
2. Otherwise build orthogonal candidates
   `s -> (s.x, yA) -> (lane, yA) -> (lane, yB) -> (t.x, yB) -> t`.
   - Take `yA` and `yB` from `{ s.y+16, (s.y+t.y)/2, t.y-16 }` with `yA <= yB`.
   - Take `lane` from `{ s.x, t.x }`, plus for each blocking obstacle `r.x - MARGIN - 4` and
     `r.x + r.w + MARGIN + 4`.
   - Drop zero-length segments. Sort the candidates by total length, then by bend count.
   - Return the first candidate whose segments all clear the inflated obstacles
     (use `segmentHitsRect`), with `kind:"orthogonal"`.
3. If no candidate clears, return the shortest candidate. It must be deterministic.
4. The orthogonal path is `M`/`L` with each corner rounded by a `Q` at radius
   `min(RADIUS, half of each adjacent segment)`. `mid` is the point at half the polyline length.
- Callers exclude the link's own source and target rects from `obstacles`. LinkEdge keeps
  adding the parallel offset `dx` to both endpoints before calling `routeLink`.

## check-layout `edge-through-node` rule
- For every `.react-flow__edge-path`, sample a point every 4 px of `getTotalLength()` and convert
  each to screen coordinates with `getScreenCTM`.
- For every device rect that is not the link's source or target, shrink the rect by TOL. If any
  sample falls inside it, call `add("edge-through-node", edgeId, nodeId)`.
- Report each pair once. The rule always runs, not only with `--labels`.

## Acceptance criteria
- `routing.test.ts` covers all of the following:
  - A clear straight-down pair returns `kind:"bezier"`, and the path equals `getBezierPath`.
  - A rect placed between s and t returns `kind:"orthogonal"`. No segment hits the inflated rect.
  - Demo-like case: source above, target below-left, a sibling card on the bezier's path.
  - The result is deterministic: two calls return the same path.
  - Every corner `Q` radius is at most 8 and never exceeds half the adjacent segment.
  - With no obstacles, `mid` equals the bezier midpoint within 1 px.
  - `segmentHitsRect` handles touching, inside and miss cases.
- `cd frontend && npm run lint && npm run typecheck && npm test && npm run build` all pass.
  Backend `ruff check` and `pytest` stay green.
- With the backend running on the demo seed, `npm run check:layout` exits 0. All existing rules
  still pass and `edge-through-node` reports nothing. With the router disabled (temporarily
  returning the bezier), the same command reports at least one `edge-through-node` for
  `core-sw`/`ap-hall`. Note this in the commit message. Do not commit the disabled router.
- Regenerate `docs/screenshots/canvas-layout-after.png`: links routed around cards, none crossing one.

## UI notes (taste rules)
- One stroke weight (1.5 px, 2 px selected), per-kind theme colour, no arrowheads, same dashes.
- Corners are rounded, never sharp. Routes must look calm: no zig-zags, and at most 4 bends.
- No new UI states (an edge has none). Unmeasured obstacles are ignored. Share view, export and
  auto-layout are untouched; they inherit the routing through LinkEdge.
