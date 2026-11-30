# Custom xyflow node, zone and edge components (5b)

## Goal
Wrap the existing `Faceplate` (frontend/src/canvas/Faceplate.tsx) and link glyphs as @xyflow/react
custom node/edge types, plus a pure mapper from API `CanvasDetail` to xyflow nodes/edges. No API
calls, no editing, no saving: milestone 6 wires these into the real canvas screen. Do not change Faceplate's props.

## Files
- `frontend/src/canvas/flowTypes.ts` - types: `DeviceNodeData { type: NodeType; label; ip; hostname; status?: FaceplateStatus; apiId: number }`,
  `ZoneNodeData { name; kind: ZoneKind; vlanId: number | null; color: string }`, `LinkEdgeData { kind: LinkKind; label; vlanId; speedMbps }`,
  and `DeviceFlowNode = Node<DeviceNodeData, "device">`, `ZoneFlowNode = Node<ZoneNodeData, "zone">`, `LinkFlowEdge = Edge<LinkEdgeData, "link">`.
- `frontend/src/canvas/DeviceNode.tsx` - `NodeProps<DeviceFlowNode>`; renders `<Faceplate selected={selected} .../>`
  with one target `Handle` (Position.Left) and one source `Handle` (Position.Right), styled small (8 px), `--line` border, `--action` on hover.
- `frontend/src/canvas/ZoneNode.tsx` - group box: dashed 1 px border in `color` (fallback `--line`), very low-alpha fill
  (color-mix, max 6%), header row top-left with name and, for kind `vlan`, a `VLAN 20` chip in tabular numerals. No handles.
- `frontend/src/canvas/LinkEdge.tsx` - `EdgeProps<LinkFlowEdge>`; uses `getBezierPath` + `BaseEdge`. Stroke per kind:
  ethernet solid 1.5 px; wifi dashed `6 4`; vlan solid 2 px in `--action`; virtual dotted `1 4` round caps.
  Selected edge uses `--action` and 2.5 px. If `label` or `speedMbps` set, render `EdgeLabelRenderer` pill
  (`1G` for 1000, `10G` for 10000, else `<n>M`) in mono tabular numerals, with the kind glyph (12 px) from `linkGlyphs`.
- `frontend/src/canvas/registry.ts` - `export const nodeTypes = { device: DeviceNode, zone: ZoneNode }` and
  `export const edgeTypes = { link: LinkEdge }` defined at module scope (never inline in render).
- `frontend/src/canvas/toFlow.ts` - `toFlow(detail: CanvasDetail): { nodes: (ZoneFlowNode|DeviceFlowNode)[]; edges: LinkFlowEdge[] }`
  - ids are strings: `n-<id>`, `z-<id>`, `l-<id>`.
  - zones first in array, `position {x,y}`, `style {width,height}`, `zIndex -1`, `selectable true`, `draggable true`.
  - device nodes with `zone_id` set get `parentId: "z-<zone_id>"` and position relative to zone (node.x - zone.x, node.y - zone.y);
    if the zone id is missing from `detail.zones`, leave unparented with absolute position.
  - edges: `source n-<source_id>`, `target n-<target_id>`, `type "link"`; drop edges whose endpoints are missing.
  - also export `fromFlowPositions(nodes)` returning `Layout["nodes"]` and `Layout["zones"]` arrays with absolute coordinates
    (add parent zone position back for parented devices). Round to integers.
- `frontend/src/canvas/flow.css` - styles for the three components; use tokens only, with no hex literals.
  Import `@xyflow/react/dist/base.css` (not style.css) once here.
- `frontend/src/pages/DevFlow.tsx` + route `dev/flow` in `routes.tsx` - static `ReactFlow` with a fixture `CanvasDetail`
  (2 zones incl. one VLAN 20, 7 devices covering at least 6 node types, 5 links covering all 4 kinds, one with speed 1000),
  `fitView`, `Background` (dots, `--line` colour), `Controls`. Height fills the main area. Panning/dragging local only.
- Tests: `frontend/src/canvas/toFlow.test.ts`, `frontend/src/canvas/LinkEdge.test.tsx`, `frontend/src/canvas/DeviceNode.test.tsx`.
  Add a jsdom setup file `frontend/src/test/setup.ts` (register in vite.config.ts `test.setupFiles`) stubbing
  `ResizeObserver` and `DOMMatrixReadOnly` as xyflow needs them. Render components inside `ReactFlowProvider`
  (edge tests inside an `<svg>`).

## Acceptance criteria
1. `toFlow` unit tests: id prefixes; zones precede devices; parented device gets relative position and `parentId`;
   orphan zone_id falls back to absolute; link to missing node dropped; `fromFlowPositions(toFlow(d).nodes)` returns
   the original absolute x/y for every node and zone (round trip).
2. `LinkEdge` tests: each kind yields its documented `stroke-dasharray` (none for ethernet/vlan); speed 1000 renders `1G`,
   10000 renders `10G`, 100 renders `100M`; no label pill when neither label nor speed set.
3. `DeviceNode` test: renders label and ip from data, has exactly two handles (source + target), status dot present when status given.
4. `/dev/flow` renders in the browser with zones behind devices, all four link styles distinguishable, in dark and light themes.
5. `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` pass in `frontend/`; backend checks unchanged and green.

## UI states and taste-skill rules
- Screen: `/dev/flow` (dev gallery, not linked in the sidebar). States: fixture only, so no loading/error; empty
  state is milestone 6. Zone with zero devices must still render its header cleanly.
- taste-skill: tokens only (dark/light via CSS variables), single accent (`--action`) reserved for selection and VLAN links,
  4/8 px spacing (`--s-*`), mono tabular numerals for IPs/speeds/VLAN ids, no drop-shadow glows, no gradients,
  no glassmorphism, no emoji, xyflow attribution/controls restyled to match the console (flat, `--g-alt` background, `--line` borders).
