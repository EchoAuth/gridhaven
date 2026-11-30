# Canvas screen with explicit layout save (6a)

## Goal
Open a real canvas from the API at `/canvas/:id`, let the user drag devices and zones, show a
minimap, and persist positions only when the user saves. No link creation, zone reparenting or
switcher yet (that is 6b).

## Files
- Create `frontend/src/pages/CanvasView.tsx`, `frontend/src/pages/CanvasView.test.tsx`, `frontend/src/pages/canvas-view.css`
- Create `frontend/src/canvas/layout.ts` (+ `layout.test.ts`): `buildLayout(nodes, viewport): Layout` that wraps `fromFlowPositions` and adds the viewport rounded to 2 decimals for zoom, integers for x/y.
- Change `frontend/src/routes.tsx`: add `{ path: "canvas/:id", element: <CanvasView /> }`.
- Change `frontend/src/pages/CanvasHome.tsx`: each canvas row name becomes a `<Link to={`/canvas/${id}`}>` (react-router). Update CanvasHome.test.tsx to render inside `MemoryRouter`.
- Do not touch the backend. Reuse `toFlow`, `nodeTypes`, `edgeTypes`, `flow.css`.

## API used (already exists)
- `GET /api/canvases/{id}` -> `CanvasDetail` (zones, nodes, links, viewport)
- `PUT /api/canvases/{id}/layout` body `Layout` = `{viewport:{x,y,zoom}, nodes:[{id,x,y}], zones:[{id,x,y,width,height}]}` -> `Layout`

## Screen behaviour
- Full-bleed `ReactFlow` filling the content area (no page padding), `Background` dots gap 16,
  `Controls` (showInteractive false), `MiniMap` bottom-right, pannable + zoomable, node colour from
  CSS tokens (zones use `--surface-2`, devices `--accent` at low alpha via a class or `nodeColor` fn reading token values is fine; no hard-coded hex).
- Initial viewport: the saved `viewport` if zoom != 1 or x/y != 0, else `fitView` padding 0.15.
- Top bar (via `TopbarActions`): canvas name (text, not editable), a dirty indicator, and a
  `Save layout` primary button. Button disabled when not dirty or while saving.
- Dirty = any node position change with `dragging === false` (drag end) or any zone resize, or
  viewport move end. Indicator text: `Unsaved changes` when dirty, `Saved` for 2 s after a save,
  otherwise nothing. Use tabular numerals nowhere needed here; keep it a small muted label.
- `Ctrl/Cmd+S` triggers save (preventDefault) when dirty.
- Unsaved-changes guard: `beforeunload` listener while dirty; react-router `useBlocker` when
  navigating away while dirty shows `window.confirm("Discard unsaved layout changes?")`.
- Nothing saves automatically. Save sends exactly one PUT.

## States
- Loading: skeleton block filling the canvas area, `role="status"` with sr-only `Loading canvas`.
- Error (fetch failed): `role="alert"` notice with message and `Retry` button; 404 shows
  `Canvas not found` and a link `Back to canvases` (`/canvas`).
- Empty (canvas has no nodes and no zones): canvas still renders background; centered-in-area
  (not a hero) small panel: title `This canvas is empty`, one line explaining devices arrive in the
  next milestone via the node editor or discovery, link `Back to canvases`.
- Save error: inline `role="alert"` text in the top bar next to the button; stays dirty.

## taste-skill rules (read ~/.claude/skills/taste-skill/SKILL.md before styling)
- Tokens only (`tokens.css`), both themes must look right; one accent; 4/8 px spacing.
- Minimap and controls restyled to match the console (border `--line`, bg `--surface`, no default
  white boxes in dark theme). No gradients, no glass, no emoji, no shadows heavier than tokens allow.
- Width down to 390 px: top bar items wrap or the name truncates with ellipsis; minimap hidden
  below 640 px via CSS.

## Acceptance criteria (vitest + manual)
1. `layout.test.ts`: a device inside a zone at relative (10,20) with zone at (100,200) yields absolute
   (110,220); viewport zoom 1.23456 -> 1.23.
2. `CanvasView.test.tsx` (mock fetch, `MemoryRouter` with route `/canvas/:id`, mock `ResizeObserver`
   in test setup if needed): loading status shows first; 500 shows alert and Retry refetches;
   404 shows `Canvas not found`; empty canvas shows `This canvas is empty`; ready canvas renders
   canvas name and device labels; `Save layout` is disabled initially.
3. A test that calls the save handler (exported pure helper or by simulating dirty state) asserts a
   single `PUT /api/canvases/1/layout` with a body matching the `Layout` shape.
4. CanvasHome rows link to `/canvas/<id>`.
5. `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` pass; backend `ruff` and `pytest` still pass.
6. Manual: with seeded demo DB, open `/canvas/1`, drag a node, Save, reload: position persists.

Commit: `feat(canvas): canvas screen with explicit layout save`
