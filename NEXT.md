# 31b1 Device model catalog backend

## Goal
A device model catalog: built-in YAML hint files describing real front panels (port groups), plus
user-defined models in SQLite, exposed via `/api/models`. Nodes can reference a model by slug. No UI
in this milestone (renderer is 31b2, editor is 31b3); only typed client methods.

## Files
- `backend/pyproject.toml`: add `pyyaml` dependency; package-data add `catalog/builtin/*.yaml`.
- `backend/gridhaven/catalog/__init__.py`, `catalog/schema.py` (pydantic), `catalog/loader.py`
  (load + validate all built-ins once, cached; `expand_ports(model)`).
- `backend/gridhaven/catalog/builtin/*.yaml`: at least 15 files, one model each.
- `backend/gridhaven/models/device_model.py` + export in `models/__init__.py`: table `device_models`
  (id, slug unique String(80), vendor, name, kind, height_u, layout_json JSON, timestamps).
- `backend/gridhaven/migrations/versions/0007_device_models.py`: create table; add nullable
  `nodes.model_slug` String(80). Downgrade reverses both (batch mode for SQLite).
- `backend/gridhaven/schemas/canvas.py`: `model_slug: str | None` on NodeCreate/NodeUpdate (nullable)/NodeRead.
  Unknown slug (neither built-in nor user) -> 422.
- `backend/gridhaven/api/models_catalog.py`, registered on the protected router, tag `models`.
- `backend/tests/test_catalog.py`, `backend/tests/test_api_models.py`; extend `test_migrations.py`.
- `frontend/src/api/types.ts` + `client.ts` (+ `client.test.ts`): `DeviceModelSummary`,
  `DeviceModel`, `PortGroup`, `ExpandedPort`; `listModels`, `getModel`, `createModel`,
  `updateModel`, `deleteModel`, `cloneModel`; `model_slug` on `Node`/`NodeCreate`.
- `docs/api.md`: a "Device models" section.

## YAML schema (one file per model, filename = `<slug>.yaml`)
```yaml
slug: tplink-tl-sg108e        # ^[a-z0-9][a-z0-9-]{1,79}$
vendor: TP-Link
name: TL-SG108E
kind: switch                  # switch|router|firewall|ap|patch_panel|nas|server|mini_pc
height_u: 0                   # 0 = desktop, 1..4 rack units
groups:
  - id: lan                   # unique within model
    type: rj45                # rj45|sfp|sfp_plus|sfp28|qsfp|console|mgmt|usb
    count: 8                  # >= 1
    start: 1                  # first port number
    rows: 1                   # 1..4
    numbering: sequential     # sequential | odd_top (1,3,5 top row; 2,4,6 bottom)
    speed_mbps: 1000
    poe: ""                   # range list like "1-4,7"; must lie inside start..start+count-1
```
Total ports across groups 1..96; port numbers must not collide across groups of the same type.

Built-ins (>=15) must cover every kind above. Suggested: tplink-tl-sg108e, tplink-tl-sg2428p,
netgear-gs308, ubiquiti-usw-lite-8-poe, ubiquiti-usw-24-poe, mikrotik-crs326-24g-2s,
mikrotik-hex-rb750gr3, ubiquiti-udm-pro, protectli-fw4b, ubiquiti-u6-lite, synology-ds920,
generic-patch-24, generic-patch-48, generic-1u-server, raspberry-pi-4, intel-nuc.
Port counts/SFP/PoE must match the vendor datasheet; if unsure, mark nothing as PoE rather than guess.

## API (all behind auth)
- `GET /api/models?kind=&q=` -> `[{slug, vendor, name, kind, height_u, port_count, builtin}]`,
  sorted vendor then name; `q` matches vendor/name/slug case-insensitively.
- `GET /api/models/{slug}` -> summary fields + `groups` + `ports: [{number, label, group, type,
  speed_mbps, poe, row, col}]` (expanded, deterministic order). 404 if unknown.
- `POST /api/models` body = YAML schema as JSON -> 201; slug taken (built-in or user) -> 409; invalid -> 422.
- `PUT /api/models/{slug}` user model only; built-in -> 403; slug in body must equal path.
- `DELETE /api/models/{slug}` built-in -> 403; referenced by any node -> 409 with node count; else 204.
- `POST /api/models/{slug}/clone` body `{slug, name}` -> 201 user model copying groups (works on built-ins).

## Acceptance criteria
1. `pytest` passes: every built-in loads and validates; >=15 built-ins; every kind is covered.
2. Expansion test: `odd_top` 24-port model gives port 1 at row 0 col 0, port 2 at row 1 col 0.
3. Validation tests: overlapping PoE range, duplicate group id, 0 count, >96 ports, bad slug -> 422.
4. API tests for list filters, get, create/409, PUT/DELETE on built-in -> 403, delete in-use -> 409, clone.
5. Node create/update with valid `model_slug` round-trips; unknown slug -> 422; migration up/down test.
6. Unauthenticated `GET /api/models` -> 401.
7. `ruff check`, `ruff format --check`, frontend `lint`, `typecheck`, `vitest`, `build` all green.
