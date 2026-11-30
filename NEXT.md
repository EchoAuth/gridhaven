# Canvas auto-layout (26c)

## Goal
Demo and any never-arranged canvas render as a calm top-down tree: no overlapping nodes, every node
inside its zone, zones never overlap. Implements the layout half of BRIEF.md "Canvas layout". Visual
styling (handles, edge look, colours, labels) is 26d: do not touch it here.

## Engine: `frontend/src/canvas/autoLayout.ts` (new, pure, no React)
- Add dependency `@dagrejs/dagre` (elkjs breaks the 450 KB chunk budget). Import only from this file.
- `autoLayout(nodes: Node[], links: Link[], zones: Zone[], sizes?: Map<number,{w:number,h:number}>): Layout`
  (api types; returns absolute coords, same shape as `PUT /layout`; viewport `{x:0,y:0,zoom:1}`).
  Default node size 200x72 when `sizes` lacks an entry (CanvasView passes measured sizes).
- Rank by type: router 0; switch, ap 1; server, nas 2; vm, container, iot 3; service 4. For layout,
  orient each link (and each `parent_id` pair without a link) from lower to higher rank; equal rank keeps
  source->target. Drop self-loops; break cycles via dagre `acyclicer: "greedy"`.
- Two levels: (1) per zone, dagre `rankdir TB, ranksep 80, nodesep 48` on its children with intra-zone
  edges; zone size = children bbox + 24 px padding on all sides + 28 px label header on top.
  Empty zone: 240x120. (2) top level: dagre on zones (as one box each) + unzoned nodes, edges collapsed
  to zone level (dedupe, no self-loops), `ranksep 80, nodesep 48`; then offset children into their zone.
- Round all output to integers; deterministic (same input, same output).

## Backend
- Migration `backend/gridhaven/migrations/versions/0004_layout_saved.py`: `canvases.layout_saved`
  BOOLEAN NOT NULL, server_default true (existing canvases keep their positions). Downgrade drops it.
- `models/canvas.py`: `layout_saved: Mapped[bool] = mapped_column(default=False)`.
- `schemas/canvas.py` `CanvasRead`: add `layout_saved: bool`. `PUT /api/canvases/{id}/layout` and the
  layout import endpoint set it true.
- `seed.py`: all zone and node x/y = 0, zone width/height 0, `layout_saved=False`. Nothing else changes.
- Tests: `test_seed.py` (demo canvas `layout_saved` false), `test_api_canvases.py` (PUT layout flips it).

## Frontend wiring
- `api/types.ts`: `Canvas.layout_saved: boolean`.
- `pages/CanvasView.tsx`:
  - On load, if `!detail.layout_saved` and there is at least one node: wait for nodes to be measured
    (`useNodesInitialized`), run `autoLayout` with measured sizes, apply positions/zone sizes via the
    existing `toFlow` path, `fitView({ padding: 0.15 })`, mark dirty (editor) - never auto-save.
    Read-only/share view runs it too but stays non-dirty.
  - Top bar canvas toolbar button "Auto layout" (hidden read-only), key `l` (ignored in inputs, same
    guard as other shortcuts), palette command `canvas:auto-layout` "Auto layout".
  - Undo: before applying, keep previous positions in a ref; show inline "Layout applied. Undo" status
    (role=status) for 8 s; Undo or Ctrl/Cmd+Z restores them. Single step only (full undo is milestone 29).
- States: button disabled with "Arranging..." while running; on exception show inline error
  "Auto layout failed" with Retry, positions unchanged. Empty canvas: button disabled, existing empty state.
- taste-skill: one restrained secondary button matching existing toolbar buttons, no new colours,
  4/8 spacing, visible focus ring, accessible name; motion only if `prefers-reduced-motion` allows
  (no animation of nodes required).

## Overlap check: `frontend/scripts/check-layout.mjs` (new) + `"check:layout"` npm script
Reuse `screenshots.mjs` helpers (throwaway backend, fresh DB, demo seed, built `dist`, Chromium via
`CHROMIUM_PATH`). Log in/setup like screenshots.mjs, open the demo canvas at 1440x900, wait for
`.react-flow__node-device` count == seeded node count, then via `getBoundingClientRect`:
- fail if any two device nodes intersect (1 px tolerance), or any two zones intersect;
- fail if any device with a parent zone is not fully inside that zone's rect;
- fail if any device rect intersects a zone it does not belong to;
- print a table of offenders and exit 1; else print "layout ok" and save
  `docs/screenshots/canvas-layout-after.png`. Before changing code, save the current render as
  `docs/screenshots/canvas-layout-before.png` (commit both).
Add a CI step running it after the frontend build if Chromium is available in the workflow; otherwise
document the command in CONTRIBUTING.md.

## Acceptance criteria
1. `autoLayout.test.ts`: demo-shaped fixture (3 zones, 10 nodes) gives no overlapping node rects,
   no overlapping zone rects, every zoned node inside its zone with >= 24 px padding; vertical gap
   between ranked parent/child >= 80; sibling horizontal gap >= 48; router y < switch y < server y
   < vm y < service y; deterministic across two calls; empty input returns empty layout.
2. CanvasView tests: unsaved canvas triggers auto layout and dirty indicator; `l` and the button
   re-run it; Undo restores prior positions; read-only view lays out but shows no button.
3. pytest: migration upgrade/downgrade, seed flag, PUT layout flips flag. All pass.
4. `npm run check:layout` exits 0 on the fresh demo seed; both PNGs exist.
5. `npm run lint && npm test && npm run build && npm run size` and `ruff check`, `pytest` green.
