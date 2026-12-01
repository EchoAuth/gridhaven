# 31b3 Model layout editor

Goal: users can clone a built-in model, edit its port groups with a live front-panel preview, save
explicitly, and move models in and out as YAML. Builds on 31b1 (`/api/models`) and 31b2 (`FrontPanel`, `/models`).

## Backend (`backend/gridhaven/api/models_catalog.py`, `backend/tests/test_models_catalog.py`)
- `GET /api/models/{slug}/yaml` -> `text/yaml; charset=utf-8`, `Content-Disposition: attachment; filename="<slug>.yaml"`.
  Body is `yaml.safe_dump(ModelDefinition.model_dump(), sort_keys=False)`; works for built-ins and user models; 404 unknown.
- `POST /api/models/import` body `{"yaml": str, "overwrite": bool = false}` (JSON, max 64 KiB). `yaml.safe_load`,
  validate as `ModelDefinition`. 201 + `DeviceModelRead` on create. 422 with a readable message on YAML syntax error,
  non-mapping, or schema error. 403 if slug is a built-in. 409 if slug is a user model and `overwrite` is false;
  with `overwrite` true it updates (200). Requires a session (`UserDep`).
- pytest: export round-trips (export -> import with new slug -> equal groups), bad YAML 422, built-in slug 403,
  duplicate 409, overwrite 200, `!!python/object` tag rejected (safe_load), oversize 413 or 422.

## Frontend
- `frontend/src/api/client.ts` + `types.ts`: `models.exportYaml(slug): Promise<string>` (needs text response
  support in `request`, add a small `requestText` helper), `models.importYaml({yaml, overwrite}): Promise<DeviceModel>`.
  Extend `client.test.ts`.
- `frontend/src/models/expand.ts`: pure `expandModel(body: DeviceModelBody): DeviceModel | {errors: string[]}`
  mirroring `expand_ports` and the `ModelDefinition` validators (slug regex, duplicate group ids, 1..96 ports total,
  number clashes within a port type, PoE range parse "1-4,7"). `expand.test.ts` with odd_top/sequential positions
  matching backend for `mikrotik-crs326-24g-2s` and each error case.
- `frontend/src/pages/ModelEditor.tsx` + `model-editor.css`, route `models/:slug/edit` in `routes.tsx`
  (app children only, not share). Lazy-loaded like other pages.
- `Models.tsx` detail: built-in shows "Clone to edit" (dialog: new slug prefilled `<slug>-custom`, name; calls
  `models.clone`, then navigates to `/models/<new>/edit`). User model shows "Edit", "Export YAML", "Delete"
  (409 message when nodes use it). List header gets "Import YAML" (file input or paste textarea, overwrite
  checkbox shown only after a 409). "Export YAML" also on built-ins.

## Editor screen `/models/:slug/edit`
- Header: vendor, name, kind select, height_u (0-4). Slug shown read-only (mono).
- Port groups list: one row/card per group with id, type, count, start, rows, numbering, speed (Mbps), PoE ranges;
  add group, remove group, move up/down (buttons, keyboard reachable). Inline field errors from `expandModel`.
- Live preview: `<FrontPanel model={expandModel(draft)} />` updates on every edit; when invalid, keep last valid
  preview dimmed with an error list (`role="alert"`) above it.
- Save button disabled when clean or invalid; dirty indicator "Unsaved changes"; `Ctrl+S` saves; PUT `models.update`;
  server 422 shown inline. Unsaved-changes guard on navigation and `beforeunload` (reuse the Docs pattern).
- States: loading skeleton; 404 -> "Model not found" + back link; built-in slug -> read-only notice with
  "Clone to edit" button, no form; fetch error -> message + Retry; empty groups -> "Add a port group to start"
  with Add button.
- Palette entry "Models: import YAML" (opens import on `/models`).

## Taste rules
Theme tokens only (no raw hex), works in all 7 themes; 4/8 px spacing rhythm; tabular/mono numerals for counts,
ports, speeds; labelled inputs with visible focus rings; icon buttons have accessible names; no horizontal page
scroll at 390 px (groups stack, preview scrolls inside its own labelled region); no emojis; restrained copy.

## Acceptance criteria
1. `make lint test` green: ruff, pytest, eslint, tsc, vitest, `npm run build` within the bundle budget.
2. pytest covers every backend case listed above.
3. vitest `ModelEditor.test.tsx`: loads model, editing count changes rendered port count in preview, invalid PoE
   range disables Save and shows error, Save calls PUT with the draft, 422 surfaces inline, built-in shows
   read-only notice, guard fires when dirty, 404 state, empty-groups state.
4. vitest `Models.test.tsx`: Clone to edit navigates to the editor; Import YAML 409 reveals overwrite; Export
   calls the yaml endpoint.
5. Extend `frontend/scripts/models-shot.mjs` to write `docs/screenshots/model-editor.png` and
   `model-editor-paper.png` (390 px and desktop width both without page-level horizontal scroll).
