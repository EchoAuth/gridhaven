# Canvas handles and link stroke: code and unit gates (26d1a)

## Goal
Land the 26d1 code slice, already mostly in the working tree, verified by static and unit gates only.
26d1 failed only because the rendered check could not run (broken `.venv`, now fixed:
`.venv/bin/python` is Python 3.12.16 with fastapi). Rendered verification (`check:layout`, new
screenshot) is 26d1b and is OUT of scope here. Do not touch `docs/screenshots/`.
Routing around nodes (26d2), edge labels (26d3) and node/zone restyle (26e) are out of scope. The
uncommitted labels work (LabelsContext.ts, edgeLabels.ts, Labels toggle, `check:labels`) may stay if
green; do not extend it.

## Files (review existing changes; fix only what deviates)
- `frontend/src/canvas/DeviceNode.tsx`: target `Handle` `Position.Top`, source `Position.Bottom`, no
  Left/Right, class `flow-handle`, `isConnectable` passed through.
- `frontend/src/canvas/flow.css`: `.flow-handle` opacity 0; opacity 1 on `.flow-device:hover`,
  `:focus-visible`, `.canvas-view--connecting`; stays 0 when not `.connectable`; top/bottom -4px;
  120 ms transition, none under `prefers-reduced-motion`; no hard-coded hex.
- `frontend/src/canvas/flowTypes.ts`: `LinkEdgeData.parallelIndex`, `parallelCount` (numbers).
- `frontend/src/canvas/toFlow.ts`: exported `assignParallel(edges)` (unordered pair, ordered by edge
  id); link edges `zIndex: 0`, device nodes `zIndex: 1`, zones -1.
- `frontend/src/canvas/LinkEdge.tsx`: x offset `(parallelIndex - (parallelCount - 1) / 2) * 10` on both
  endpoints; stroke `var(--link-<kind>)`, width 1.5 (selected: 2, `var(--selection)`); dash `6 4` wifi,
  `1 4` virtual; no markers; `interactionWidth={12}`.
- `frontend/src/pages/CanvasView.tsx`: `elevateEdgesOnSelect={false}`; `useConnection()` inside the
  provider toggles `canvas-view--connecting`; `assignParallel` re-run after connect, delete, link save.
- `frontend/src/canvas/DeviceNode.test.tsx`: add explicit assertion that no
  `.react-flow__handle-left` or `.react-flow__handle-right` exists.

## API
No backend change. No backend file may appear in the diff.

## Tests (vitest, must exist and pass)
- DeviceNode: target `react-flow__handle-top`, source `react-flow__handle-bottom`, no left/right,
  exactly 2 handles.
- toFlow: same pair either direction gets indices 0/1 count 2; single link 0/1; zIndex 0 edges, 1 devices.
- LinkEdge: no `marker-end`/`marker-start`; wifi stroke `var(--link-wifi)` dash `6 4`; width 1.5 for
  ethernet, vlan, virtual, wifi; selected width 2 and `var(--selection)`; parallelIndex 1 of 2 shifts
  start x by +5 (test "offsets parallel links by 5px" already present; keep it).

## Acceptance (all commands exit 0, run from repo root unless stated)
1. `cd frontend && npm run lint && npm run typecheck && npm test && npm run build`.
2. `.venv/bin/ruff check backend && .venv/bin/ruff format --check backend && (cd backend && ../.venv/bin/pytest -q)`
   (use `.venv/bin/python -m ruff` / `-m pytest` if the scripts are absent).
3. `git diff --stat -- backend` is empty.
4. `grep -nE "#[0-9a-fA-F]{3,8}\b" frontend/src/canvas/LinkEdge.tsx frontend/src/canvas/flow.css` prints nothing.
5. `grep -n "markerEnd\|markerStart" frontend/src/canvas/LinkEdge.tsx` prints nothing.
6. Commit as `feat: Canvas handles and link stroke (26d1a)` (exclude NEXT.md, VERDICT.md).

## UI states and taste-skill rules
- Screens `/canvas/:id`, `/share/:key`: empty, loading, error states unchanged.
- Taste: no arrowheads, glows or link shadows; one accent (selection); thin uniform strokes from theme
  tokens only; visible focus ring on a focused handle; motion at most 120 ms, respects reduced motion.
