# 29d Level-of-detail zoom

## Goal
Device cards change how much they show based on canvas zoom: far (zoom < 0.6) shows icon and status only,
mid (0.6 to 1.2) is today's card, detail (> 1.2) adds hostname and service ports. The card's outer box never
changes size between levels, so auto-layout, routing, labels and overlap rules stay valid at every zoom.

## Files
- NEW `frontend/src/canvas/lod.ts`: `export type Lod = "far" | "mid" | "detail"`;
  `export const LOD_FAR = 0.6, LOD_DETAIL = 1.2, LOD_HYSTERESIS = 0.05`;
  `export function lodForZoom(zoom: number, prev?: Lod): Lod`. Without `prev`: plain thresholds
  (`< 0.6` far, `> 1.2` detail, else mid). With `prev`: only leave a level once zoom is 0.05 past the
  boundary (far stays far until zoom >= 0.65; detail stays detail until zoom <= 1.15; mid leaves to far
  below 0.6 and to detail above 1.2). Pure, no React.
- NEW `frontend/src/canvas/lod.test.ts`: thresholds, both boundaries, hysteresis in both directions, NaN/0 -> far.
- `frontend/src/pages/CanvasView.tsx`: read zoom with `useStore((s) => s.transform[2])` from @xyflow/react,
  keep the level in a ref-backed `useMemo`/state using `lodForZoom(zoom, prev)` so React re-renders only
  when the level changes. Put `data-lod={lod}` on the element that wraps `<ReactFlow>` (ancestor of
  `.react-flow__viewport`). Applies in the share view too.
- `frontend/src/canvas/Faceplate.tsx`: always render the hostname span (`faceplate__host`, only when both ip
  and hostname exist) and the port spans; visibility is controlled purely by CSS. Chip markup: name in
  `faceplate__chip-name`, port in existing `faceplate__port`. No new props.
- `frontend/src/canvas/faceplate.css` (+ `flow.css` if the selectors live there):
  - Default (no `data-lod` ancestor) = mid: identical to today except `faceplate__host` and
    `faceplate__port` are `visibility: hidden; width: 0` style collapsed inside their line (no height change).
  - `[data-lod="far"]`: label, sub line, tag and chips get `visibility: hidden` (not `display: none`, the
    box must keep its size); icon tile scaled up to 32 px and centred absolutely in the card; status dot
    stays, enlarged to 12 px, and keeps its non-colour cue (DOWN/DEGRADED tag is replaced by the halo plus
    an outline ring on the dot so status is still readable without colour).
  - `[data-lod="detail"]`: sub line shows `ip · hostname` (hostname truncated with ellipsis, mono for ip),
    chips show `name port` (port in mono, tabular numerals). Same line count as mid.
  - No transitions on width/height; opacity fade 120 ms only when `prefers-reduced-motion: no-preference`.
- `frontend/src/canvas/Faceplate.test.tsx`: renders host span and ports; snapshot updated.
- `frontend/scripts/check-layout.mjs`: new flag `--lod`. Steps: load demo canvas, then for each target
  level far/mid/detail press the React Flow Controls zoom in/out buttons until the wrapper's `data-lod`
  equals the target (max 20 clicks, fail otherwise), wait for idle, run the existing overlap,
  edge-through-node and visible-handle rules, plus: (a) footprint rule, every `.react-flow__node-device`
  has the same `offsetWidth`/`offsetHeight` at all three levels (tolerance 1 px); (b) far: every
  `.faceplate__label` has computed `visibility: hidden` and every status dot is visible;
  (c) detail: at least one `.faceplate__host` and one `.faceplate__port` is visible.
  Screenshots `docs/screenshots/canvas-lod-far.png`, `canvas-lod-detail.png`.
- `frontend/package.json`: script `"check:lod": "node scripts/check-layout.mjs --lod"`.
- `docs/configuration.md` or README canvas section: one short paragraph on LOD thresholds.

## Acceptance criteria
1. `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` pass in `frontend/`; backend
   `ruff check` and `pytest` still pass.
2. `lod.test.ts` covers: 0.59 -> far, 0.6 -> mid, 1.2 -> mid, 1.21 -> detail; `lodForZoom(0.62, "far")`
   -> far; `lodForZoom(0.66, "far")` -> mid; `lodForZoom(1.17, "detail")` -> detail; `lodForZoom(1.14, "detail")` -> mid.
3. `npm run check:lod` exits 0 against the real backend with demo seed; existing `check:layout`,
   `check:labels`, `check:layout:ortho`, `check:layout:collapsed` still exit 0.
4. PNG/SVG export output is unchanged (mid level) regardless of current zoom.
5. No horizontal page scroll at 390 px; bundle budget (`check-bundle.mjs`) still passes.

## UI states and taste-skill rules
- Screen: `/canvas/:id` and `/share/:key`. Empty canvas, loading and error states unchanged (no LOD there).
- Taste rules: calm dense ops console, 4/8 px rhythm, tabular numerals for ports and IPs, mono for IP,
  status never conveyed by colour alone, no layout shift while zooming, motion only if reduced-motion allows,
  works in all 7 themes (spot-check Paper and Slate Contrast screenshots).
