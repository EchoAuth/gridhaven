# Canvas export PNG/SVG and JSON layout export/import (9)

## Goal
Users can download the current canvas as PNG or SVG, and download/restore its layout (positions,
zone sizes, viewport) as a JSON file. One new npm dependency: `html-to-image` (exact version pinned).

## Backend
- CHANGE `backend/gridhaven/schemas/canvas.py` (+ export in `schemas/__init__.py`): `LayoutFile`
  `{ format: Literal["gridhaven.layout"], version: Literal[1], canvas_id: int, canvas_name: str,
  exported_at: datetime (UTC, ISO 8601), layout: Layout }`.
- CHANGE `backend/gridhaven/api/canvases.py`:
  - `GET /api/canvases/{id}/layout/export` -> 200 `LayoutFile`, header
    `Content-Disposition: attachment; filename="<slug(app_name)>-<slug(canvas name)>-layout.json"`
    (slug = lowercase, non-alphanumerics -> `-`, trimmed). 404 for unknown canvas.
  - `POST /api/canvases/{id}/layout/import` body `LayoutFile` -> 200 `Layout` (the saved result).
    Wrong `format`/`version` -> 422 (pydantic). `canvas_id` != path id -> 422 with detail
    `"layout was exported from canvas <n>, not <id>"`. Unknown node/zone ids -> 422, same message as
    `PUT /layout`. Refactor the PUT body into a shared `_apply_layout(session, canvas, layout)` helper;
    PUT behaviour must not change. Tag `canvases`.
- NEW tests in `backend/tests/test_api_canvases.py`: export shape + header; export -> move a node via
  PUT -> import restores the original x/y; wrong format 422; canvas_id mismatch 422; unknown node 422;
  unknown canvas 404 on both routes.

## Frontend
- CHANGE `frontend/src/api/types.ts` + `client.ts`: `LayoutFile` type; `canvases.exportLayout(id)`
  (GET, returns `LayoutFile`) and `canvases.importLayout(id, file: LayoutFile)` (POST, returns `Layout`).
- NEW `frontend/src/canvas/exportImage.ts`:
  - `imageBounds(nodes)` uses `getNodesBounds` + `getViewportForBounds` from `@xyflow/react` to fit
    all nodes into the image with 32 px padding; output size = bounds * 2 (cap longest side at 4096).
  - `exportCanvasImage(kind: "png" | "svg", el, nodes, fileName)`: renders
    `.react-flow__viewport` with `html-to-image` `toPng`/`toSvg`, background colour read from the
    `--bg` (or the existing canvas background) CSS variable so both themes export correctly; filters
    out `.react-flow__minimap`, `.react-flow__controls`, `.react-flow__panel`, handles and the editor
    panel. Triggers a download via a temporary `<a download>`.
  - `downloadJson(data, fileName)` helper (Blob + object URL, revoked afterwards).
  - `parseLayoutFile(text): LayoutFile` throws `Error("Not a Gridhaven layout file")` on bad JSON,
    wrong `format` or `version`.
- NEW `frontend/src/canvas/ExportMenu.tsx` + `export.css`: one "Export" button in the canvas bar
  (`aria-haspopup="menu"`, `aria-expanded`) opening a `role="menu"` with `role="menuitem"` rows:
  "Download PNG", "Download SVG", "Download layout JSON", separator, "Import layout JSON...".
  Arrow keys move, Enter/Space activate, Escape closes and returns focus to the button, outside click
  closes. Import uses a hidden `<input type="file" accept="application/json,.json">`.
- CHANGE `frontend/src/pages/CanvasView.tsx`: mount `ExportMenu` before Save. Image file names use
  `<canvas-slug>.png|svg`. Image export renders what is on screen (unsaved positions too). Layout JSON export downloads the server copy; if `dirty`, the menu row shows a muted
  "saved layout only" note. Import: if `dirty`, `window.confirm("Discard unsaved layout changes and
  import?")` first; on success `CanvasView` refetches the detail and remounts `Editor` (bump a `key`)
  and shows "Layout imported" in the existing `canvas-bar__state` slot for 2 s. Register palette
  commands (group Canvas): "Export as PNG", "Export as SVG", "Export layout JSON", "Import layout JSON".
- Tests (vitest): `exportImage.test.ts` for `parseLayoutFile` (valid, bad JSON, wrong format) and
  `imageBounds` (padding, 4096 cap); `ExportMenu.test.tsx` for keyboard operation and Escape focus
  return; extend `CanvasView.test.tsx`: import with a valid file calls `importLayout` and refetches;
  an invalid file shows the error alert and calls nothing; dirty + cancel confirm aborts.
  Mock `html-to-image` in tests.

## States
- Exporting an image: the menu closes, the Export button shows "Exporting" and is disabled until done.
- Empty canvas: PNG/SVG rows disabled with title "Nothing to export yet"; layout JSON rows still work.
- Errors (image render failure, network, 422): message in the existing `canvas-bar__error` alert
  (role="alert"), using the server `detail` text for 422s. Nothing on the canvas changes on error.

## Taste rules that apply
Tokens only (colours, radii, 4/8 spacing); the menu is a flat surface with a 1 px border, no blur, no
shadow stacks; one accent used only for focus/active row. Visible focus on every item. Motion
120-160 ms opacity only, removed under `prefers-reduced-motion`. Works in both themes and at 390 px
(menu anchored right, never wider than viewport minus 16 px; "Export" label collapses to an icon
button with aria-label "Export" below 640 px, reusing the `canvas-bar__more` pattern). New
original SVG icon for export in `icons/nav.tsx`; no emoji.

## Acceptance
1. Backend `ruff check`, `ruff format --check`, `pytest`; frontend `lint`, `typecheck`, `test`, `build`
   all pass (`make lint test build`).
2. `curl -i /api/canvases/1/layout/export` returns the JSON file with the attachment header; POSTing
   that same body back to `/import` returns 200 and an identical layout.
3. On `/canvas/:id`, Export > Download PNG and Download SVG produce non-empty files showing all nodes,
   without minimap or controls, in the current theme's background.
4. Move a node, save, import a previously exported layout: the node returns to its old position after
   the automatic reload, and the canvas is not dirty.
5. Importing a non-layout file shows "Not a Gridhaven layout file" and sends no request.
6. The Export menu is fully keyboard operable with the ARIA roles above; palette lists the 4 commands.
