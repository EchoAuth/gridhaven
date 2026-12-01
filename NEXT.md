# Racks backend (33a1)

## Goal
Data model and REST API for racks: a rack has a height in U, devices (nodes) are mounted at a
U position (bottom U = 1), and the rack reports a power budget and summed draw. Backend + typed
client only; no UI in this milestone.

## Files
- `backend/gridhaven/models/rack.py` (new): `Rack`, `RackUnit`; export in `models/__init__.py`
- `backend/gridhaven/migrations/versions/0016_racks.py` (new, revises `0015`); keep lines <= ruff limit
- `backend/gridhaven/schemas/rack.py` (new), `backend/gridhaven/api/racks.py` (new)
- `backend/gridhaven/main.py`: `protected.include_router(racks.router)` (tag `racks`)
- `backend/tests/test_api_racks.py` (new)
- `frontend/src/api/types.ts`, `frontend/src/api/client.ts` (+ a case in `client.test.ts`)

## Model
- `racks`: id, canvas_id (FK canvases, CASCADE), name String(80), location String(120) default "",
  height_u int (1..60, default 42), power_budget_w float|null, notes Text default "", timestamps.
  Unique (canvas_id, name).
- `rack_units`: id, rack_id (FK racks, CASCADE), node_id (FK nodes, CASCADE, unique: a node is in
  at most one rack), position_u int (>= 1, bottom U of the device), height_u int (1..10),
  face String(8) `front|rear` default front, power_draw_w float|null, timestamps.
- Height resolution when `height_u` omitted on mount: node.model_slug -> built-in catalog
  (`catalog.loader.load_builtin()`) or `device_models` row; if `height_u` there is 0 or no model, use 1.

## API (all behind session auth, same deps as `api/health_items.py`)
- `GET /api/racks?canvas_id=` -> `RackOut[]` sorted by name
- `POST /api/racks` {canvas_id, name, location?, height_u?, power_budget_w?, notes?} -> 201 RackOut;
  409 on duplicate name in canvas; 404 unknown canvas
- `GET /api/racks/{id}` -> RackOut; `PATCH /api/racks/{id}` (partial) -> RackOut; `DELETE` -> 204
  PATCH reducing height_u below a mounted device's top U -> 422 with message naming the device
- `POST /api/racks/{id}/units` {node_id, position_u, height_u?, face?, power_draw_w?} -> 201 RackUnitOut
- `PATCH /api/racks/{id}/units/{unit_id}` {position_u?, height_u?, face?, power_draw_w?} -> RackUnitOut
  (moving a device = PATCH position_u)
- `DELETE /api/racks/{id}/units/{unit_id}` -> 204
- RackOut: {id, canvas_id, name, location, height_u, power_budget_w, notes, units: RackUnitOut[],
  used_u, free_u, power_draw_w (sum of known draws), power_over_budget bool, created_at, updated_at}
- RackUnitOut: {id, rack_id, node_id, node_label, node_type, model_slug, position_u, height_u,
  top_u (= position_u + height_u - 1), face, power_draw_w}
- Mount validation (422 unless stated): node must belong to the rack's canvas; top_u <= rack.height_u;
  position_u >= 1; U range must not overlap another unit on the same face (front vs rear never
  conflict); node already mounted anywhere -> 409. Error detail is a readable string.

## Acceptance criteria
1. `alembic upgrade head` from empty DB and downgrade to 0015 both work.
2. pytest covers: create/list/get/patch/delete rack; duplicate name 409; mount with explicit height;
   mount using catalog height (a node with `model_slug="tplink-tl-sg2428p"` gets height 1,
   `generic-patch-48` gets 2); default 1U without model; overlap 422; out-of-bounds 422;
   node from another canvas 422; double mount 409; move via PATCH incl. overlap check; shrink
   rack below mounted device 422; power sum and `power_over_budget`; deleting a node removes its
   unit; deleting a rack removes units; 401 without session.
3. Typed client: `listRacks(canvasId)`, `getRack`, `createRack`, `updateRack`, `deleteRack`,
   `mountRackUnit`, `updateRackUnit`, `unmountRackUnit`, types `Rack`, `RackUnit`.
4. `ruff check`, `ruff format --check`, `pytest`, frontend `lint`, `typecheck`, `vitest`, `build` all green.
5. OpenAPI shows the routes under tag `racks`; `docs/api.md` gets a short Racks section.
