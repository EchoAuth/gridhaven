# 35a1 Model hardware spec schema

## Goal
Device models (built-in YAML and user models) carry an optional `specs` block with hardware specs.
Built-ins can also come from multi-model family files under `backend/gridhaven/catalog/models/`.
Backend + typed client only; no UI, no real catalog data (35b/35c add data with vendor sources).

## Files
- `backend/gridhaven/catalog/schema.py`: add spec models, `specs: ModelSpecs | None = None` on
  `ModelDefinition`; `DeviceModelRead.specs: ModelSpecs | None`; `DeviceModelSummary` gains
  `family: str | None`, `form_factor: str | None`, `ram_max_gb: int | None`, `has_25_bay: bool`,
  `max_nic_mbps: int | None` (derived from specs, for 35d filters).
- `backend/gridhaven/catalog/loader.py`: also load `catalog/models/*.yaml` family files (below).
- `backend/gridhaven/catalog/models/.gitkeep` (directory exists, empty for now).
- `backend/gridhaven/models/device_model.py`: `specs_json: JSON | None`.
- `backend/gridhaven/migrations/versions/0027_model_specs.py`: add nullable `device_models.specs_json`
  (revises 0026, downgrade drops it).
- `backend/gridhaven/api/models_catalog.py`: store/read `specs` on create/update/import/clone,
  include it in `/{slug}` and `/{slug}/yaml`; `_summary` fills the derived fields.
- `backend/gridhaven/cli.py`: `gridhaven catalog-lint [paths...]` validates built-in + family files
  (or given paths), prints `file: error` lines, exit 1 on any error, 0 with "N models OK".
- `ci/workflows/ci.yml`: backend job runs `gridhaven catalog-lint` after pytest.
- `frontend/src/api/client.ts` (or its types file): `ModelSpecs` TS types, `specs` on model read,
  new summary fields. No component changes.
- Tests: `backend/tests/test_catalog_specs.py`, extend `test_api_models.py`, migration test if one
  pattern exists for prior migrations.

## Spec schema (all fields optional unless noted; unknown keys rejected, `extra="forbid"`)
```
specs:
  family: str              # "ThinkCentre Tiny"
  form_factor: tiny|micro|mini|sff|desktop|tower|1u|2u|4u|desktop_switch|rack_switch
  release_year: int 1990..2100
  cpu_options: [{name: str (req), cores: int>=1, threads: int>=1, base_ghz: float>0,
                 boost_ghz: float>0, tdp_w: int>0}]          # threads>=cores, boost>=base
  ram: {type: str ("DDR4"), slots: int 0..16, max_gb: int>0, speed_mts: int>0}
  storage: {m2_nvme: int>=0, m2_sata: int>=0, bays_25: int>=0, bays_35: int>=0, pcie: str}
  nics: [{count: int>=1 (req), speed_mbps: int>0 (req), chipset: str}]
  video: str;  usb: str;  power_w: int>0;  power_type: adapter|internal|poe
  poe_budget_w: int>0;  vpro_amt: bool
  dimensions_mm: {w: float>0, d: float>0, h: float>0};  weight_kg: float>0
  source: https URL;  verified: bool (default false)
```
Rule: `verified: true` requires `source` (https). Message: `verified specs need a source URL`.

## Family file format (`catalog/models/<vendor>-<family>.yaml`)
```
vendor: Lenovo
family: ThinkCentre Tiny
models: [ <ModelDefinition without vendor; specs.family defaults to the file family> ]
```
Each model gets the file's vendor. Slugs must be unique across builtin/ and models/ (raise on dupes).
The filename-equals-slug rule stays for `builtin/` single files only.

## Acceptance criteria
1. `cd backend && ruff check . && ruff format --check . && pytest` all pass; `alembic` upgrade to 0027
   and downgrade to 0026 run clean on a temp SQLite DB.
2. Validation tests: verified without source fails; http (non-https) source fails; threads < cores
   fails; boost < base fails; unknown key fails; a model with no `specs` still validates.
3. Loader test: a family file written to a tmp dir (monkeypatch the dir) yields models with the file
   vendor and `specs.family`; a duplicate slug across files raises.
4. API: `POST /api/models` with specs, then `GET /api/models/{slug}` returns identical specs; `PUT`
   replaces them; YAML export then `/import` round-trips specs; clone of a built-in copies specs.
5. `GET /api/models` rows include `form_factor`, `ram_max_gb`, `has_25_bay`, `max_nic_mbps` (null/false
   when no specs); existing tests still pass unchanged.
6. `gridhaven catalog-lint` exits 0 on the repo; on a tmp file with `verified: true` and no source
   it exits 1 and prints the filename.
7. Frontend `npm run lint && npm run typecheck && npm test && npm run build` pass.
8. Commit: `feat: 35a1 Model hardware spec schema`.
