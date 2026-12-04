# 35d3 Model filters and add device from model

## Goal
Let people find a model by its specs (vendor, family, form factor, max RAM, 2.5" bay, 2.5G NIC)
in both the `/models` catalog and the node form's model picker. Add an "Add device from model"
action that creates a node with name, type, model and installed specs filled in.
`DeviceModelSummary` already has `family`, `form_factor`, `ram_max_gb`, `has_25_bay` and
`max_nic_mbps` (see `catalog/loader.py:derive_summary`), so filtering needs no migration.

## Backend
- `backend/gridhaven/api/models_catalog.py` `list_models`: add optional query params
  `vendor` (case-insensitive exact), `family` (case-insensitive exact), `form_factor` (FormFactor),
  `ram_min_gb: int` (keeps `ram_max_gb >= n`), `bay_25: bool` (true keeps `has_25_bay`),
  `nic_min_mbps: int` (keeps `max_nic_mbps >= n`). Filters AND together and with `kind`/`q`.
  Models with no specs fail any spec filter. An invalid `form_factor` returns 422.
- New `GET /api/models/facets` -> `{"vendors": [str], "families": [str], "form_factors": [str]}`,
  sorted and distinct over built-in and user models. Register it before `/{slug}` so the route matches.
- `backend/tests/test_api_models_filters.py`: each filter on its own, combined filters,
  no-spec models excluded, 422 on a bad form factor, facets contents.

## Frontend
- `frontend/src/api/client.ts` + `types.ts`: extend `models.list` params with the six filters.
  Add `models.facets()` and a `ModelFacets` type.
- `frontend/src/models/filters.ts` (new): `ModelFilters` type, `toParams(filters)`,
  `fromSearchParams(sp)` and `toSearchParams(filters)` (URL keys: vendor, family, form, ram, bay25, nic),
  plus `KIND_TO_NODE_TYPE` (switch->switch, router->router, firewall->router, ap->ap,
  patch_panel->switch, nas->nas, server->server, mini_pc->server). Unit-tested in `filters.test.ts`.
- `frontend/src/models/ModelFilterBar.tsx` (new): a compact row with vendor/family/form-factor
  selects (options from facets), a "RAM max at least" select (8/16/32/64/96 GB), and toggles for
  "2.5\" bay" and "2.5G+ NIC" (`nic_min_mbps=2500`). Shows "Clear" when any filter is set. Controlled
  through props. Collapses behind a "Filters (n)" disclosure below 640 px.
- `frontend/src/pages/Models.tsx`: filters live in the URL next to `q`/`kind`. The empty state
  reads "No models match these filters" and offers "Clear filters". Row side adds a mono `max RAM`
  value when known.
- `frontend/src/canvas/NodeForm.tsx` `ModelPicker`: render `ModelFilterBar` (local state, no URL)
  above the select, pass the filters to `api.models.list`, keep the current value as an option even
  when it is filtered out. When the model changes in create mode and type is untouched, set type from
  `KIND_TO_NODE_TYPE`.
- `frontend/src/models/AddDeviceDialog.tsx` (new, uses `models/Dialog.tsx`): opened by an
  "Add device" button on the `/models/:slug` detail header. Fields: canvas (from `api.canvases.list`,
  required), name (default `"<vendor> <name>"`), type (default from mapping), CPU (a select from
  `specs.cpu_options` with a "None" option, preselected when there is exactly one), RAM installed GB
  (blank by default). On submit: `api.nodes.create(canvasId, {type,label,model_slug})`, then
  `putNodeSpecs(id, …)` from `api/client.ts` with cpu_model/cores/threads,
  ram_installed_gb, `ram_slots_total` from `specs.ram.slots`. Only send fields that have values. Then
  navigate to `/canvas/{canvasId}?node={id}`. If the specs PUT fails after the node exists, still
  navigate and show a toast/inline "Device created, specs not saved".
- States: the dialog loads canvases (skeleton line), shows an error with Retry, shows "Create a canvas
  first" with a link to `/` when the canvas list is empty, and disables Submit while busy. The filter
  bar hides the facet selects while facets load and keeps the toggles usable if facets fail.

## Taste-skill rules
Dense tool-like controls, no cards around filters, 4/8 px rhythm, tabular numerals for GB/Mbps,
one accent for pressed toggles (`aria-pressed`), visible focus rings, no emoji, usable at 390 px
with no horizontal page scroll. Use existing tokens, `.select`, `.input`, `.btn`, and the `models__chip` styles.

## Acceptance criteria
1. `GET /api/models?form_factor=tiny&ram_min_gb=64` returns only tiny models with ram_max_gb >= 64,
   and `?bay_25=true&nic_min_mbps=2500` returns only models that have both. Covered by pytest.
2. `GET /api/models/facets` lists the vendors Lenovo, Dell, Netgear, TP-Link, Ubiquiti, MikroTik and Zyxel.
3. On `/models`, setting filters updates the URL. Reloading keeps them, and Clear resets them (vitest).
4. In the node form, filtering narrows the picker options and picking a mini PC model sets type `server` (vitest).
5. The Add device dialog on a model with one CPU option creates a node and PUTs specs with that CPU,
   then navigates to the canvas with `?node=` (vitest with a mocked client). A failed specs PUT still navigates.
6. The dialog's empty, loading and error states render (vitest). axe-style a11y test includes the dialog.
7. Gates: backend `ruff check`, `ruff format --check`, `pytest`; frontend `npm run lint`,
   `typecheck`, `test`, `build` all pass. Commit: `feat: model filters and add device from model (35d3)`.
