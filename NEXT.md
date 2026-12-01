# 28c Zones as containers: collapse and expand

Goal: a zone can collapse to a compact labelled chip showing its child count and worst status. Links to its
children re-anchor to the chip. The collapsed state persists in the layout, and auto-layout treats a
collapsed zone as one small box.

## Backend
- `backend/gridhaven/models/canvas.py`: `Zone.collapsed: Mapped[bool] = mapped_column(default=False)`.
- `backend/gridhaven/migrations/versions/0005_zone_collapsed.py`: revises 0004. Batch-add `zones.collapsed`
  Boolean NOT NULL, `server_default=sa.false()`. The downgrade drops it.
- `backend/gridhaven/schemas/canvas.py`: add `collapsed: bool = False` to `ZoneRead`, and
  `collapsed: bool | None = None` to `ZoneUpdate`. `LayoutZone` gets `collapsed: bool | None = None`
  (None or omitted means unchanged, the same rule as `LayoutNode.zone_id`).
- `backend/gridhaven/api/canvases.py`: `_layout` emits `collapsed`. `_apply_layout` sets it only when
  the field is in `model_fields_set` and not None. JSON layout export/import round-trips it, and old
  files without the field still import.
- Tests in `backend/tests/test_layout_collapsed.py`:
  - PUT layout with `collapsed: true`, then GET returns true.
  - Omitting the field keeps the stored value.
  - Zone PATCH toggles it.
  - Importing a layout file without `collapsed` succeeds.

## Frontend
- `frontend/src/api/types.ts`: `Zone.collapsed: boolean`, and `Layout.zones[].collapsed?: boolean`.
- `frontend/src/canvas/flowTypes.ts`: `ZoneNodeData` gains `collapsed: boolean`, `childCount: number`,
  `worst: FaceplateStatus | undefined`, `onToggle?: (id) => void`.
- New pure module `frontend/src/canvas/collapse.ts` with these exports:
  - `worstStatus(statuses: (FaceplateStatus|undefined)[]): FaceplateStatus|undefined`, ordered
    down > warn > unknown > ok.
  - `collapseView(nodes, edges, collapsedZoneIds: Set<string>)` returns `{ nodes, edges }`. It works like this:
    - Children of collapsed zones get `hidden: true`.
    - The collapsed zone node is resized to CHIP size (200x48) at the zone's x/y.
    - Each edge with an endpoint in a collapsed zone is rewritten so that endpoint is the zone node id.
    - Edges with both ends in the same collapsed zone are hidden.
    - Duplicate rewritten edges between the same pair are merged into one edge with `data.count`.
    - Original edge ids are kept in `data.memberIds`.
  - The stored zone width and height are never changed, so expanding restores the original box.
- `frontend/src/canvas/ZoneNode.tsx` chip state (when `data.collapsed`):
  - Show the name, a `num` count like "6 devices", and a status dot with a non-colour cue (the same glyph
    rules as the Faceplate dot).
  - The whole chip has source and target handles so links render to it.
  - The expanded state header gets a chevron button `aria-label="Collapse zone <name>"`, which becomes
    "Expand" when collapsed, with `aria-expanded`.
  - Double-clicking the chip expands it.
  - In the share view (read-only) the toggle works but is never saved.
- `frontend/src/pages/CanvasView.tsx`:
  - Hold `collapsed` in state, seeded from `detail.zones`.
  - Apply `collapseView` before routing and labels, so the routing obstacles use the chip box.
  - Toggling marks the layout dirty. `buildLayout` in `layout.ts` includes `collapsed` per zone.
  - Keyboard: with a zone selected, `z` toggles it. Add a palette command "Collapse/expand all zones".
- `frontend/src/canvas/autoLayout.ts`: an `LZone` with `collapsed` takes a fixed CHIP size at level 2,
  its children keep their current relative positions (no level-1 arrange), and edges collapse to it as today.
- `frontend/src/canvas/flow.css`: `.flow-zone--collapsed` chip styling uses only tokens (radius, 4/8
  spacing, 600 name, tabular count). Use no new colours except the existing zone tint.
- `frontend/scripts/check-layout.mjs`: add `--collapse` (collapse the first zone with children, then
  assert no visible edge endpoint sits on a hidden node, and that `edge-through-node` still passes).
  Add the npm script `check:layout:collapsed`.

## Screen states
- Empty zone collapsed: the chip reads "0 devices" and shows no status dot.
- Loading statuses: the dot shows `unknown`.
- A save error keeps the dirty indicator and the existing error toast.
- Taste-skill rules: one accent; status is never shown by colour alone; 4/8 rhythm; tabular numerals;
  no layout shift on toggle (the chip anchors at the zone's top-left); focus ring visible on the chevron;
  respect `prefers-reduced-motion` (with no motion preference, the only transition is 120 ms on opacity
  and size).

## Acceptance criteria
1. `ruff check`, `ruff format --check`, `pytest` (including the new tests) and `alembic upgrade head` on a
   fresh DB all pass.
2. Frontend `lint`, `typecheck`, `test` and `build` all pass. New vitest files:
   - `collapse.test.ts` covers the rewrite, merge, internal-edge hide and `worstStatus` order.
   - `autoLayout.test.ts` adds a case checking that a collapsed zone takes the chip size.
   - `ZoneNode.test.tsx` checks the chip label, count, aria-expanded, and that the toggle fires.
3. Collapse a zone, save, and reload: it is still collapsed. Expanding restores the original
   width and height.
4. `npm run check:layout`, `check:layout:ortho` and `check:layout:collapsed` exit 0 against the real
   backend. The validator also checks `docs/screenshots/canvas-zone-collapsed.png` by viewing it.
