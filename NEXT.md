# REST API for canvases, nodes, links, zones

## Goal
CRUD over the existing models in `backend/gridhaven/models/canvas.py` plus layout save/restore, all under
`/api`, tagged in OpenAPI, fully covered by pytest. No model or migration changes unless a test proves one
is needed. No auth yet (milestone 18). Backend only; no frontend changes.

## Files
- Create `backend/gridhaven/schemas/__init__.py`, `backend/gridhaven/schemas/canvas.py`: Pydantic v2
  models `XCreate`, `XUpdate` (all fields optional, PATCH semantics via `exclude_unset`), `XRead`
  (`from_attributes=True`) for Canvas, Zone, Node, Link; plus `CanvasDetail`, `Layout`.
- Create `backend/gridhaven/api/canvases.py`, `api/zones.py`, `api/nodes.py`, `api/links.py`.
- Change `backend/gridhaven/main.py`: include the four routers in the `/api` router; set
  `openapi_tags` with descriptions for `canvases`, `zones`, `nodes`, `links`, `system` (tag health/meta as system).
- Create `backend/tests/test_api_canvases.py`, `test_api_nodes.py`, `test_api_links.py`, `test_api_zones.py`.
  Use a `client` fixture in `conftest.py` (`TestClient(create_app())` in a `with` block).

## Endpoints (JSON; ids are ints; timestamps ISO 8601)
Canvases (tag `canvases`):
- `GET /api/canvases` -> `[CanvasRead]` with `node_count`, `link_count`, ordered default first then name.
- `POST /api/canvases` `{name, description?, is_default?}` -> 201 `CanvasRead`. Duplicate name -> 409.
- `GET /api/canvases/{id}` -> `CanvasDetail` = `CanvasRead` + `zones[]`, `nodes[]`, `links[]`.
- `PATCH /api/canvases/{id}` -> `CanvasRead`. `DELETE /api/canvases/{id}` -> 204 (cascades).
- Setting `is_default=true` on one canvas clears it on all others (same transaction).
- `GET /api/canvases/{id}/layout` -> `Layout`.
- `PUT /api/canvases/{id}/layout` body `Layout` -> 200 `Layout`. Atomic: one unknown id -> 422, nothing written.
  `Layout = {viewport:{x,y,zoom}, nodes:[{id,x,y}], zones:[{id,x,y,width,height}]}`.
  Ids must belong to this canvas. Omitted nodes/zones are left untouched.
Zones (tag `zones`): `GET /api/canvases/{cid}/zones`, `POST /api/canvases/{cid}/zones`,
  `GET|PATCH|DELETE /api/zones/{id}`. Fields: name(1-80), kind(zone|vlan), vlan_id(1-4094, required
  when kind=vlan, else null), color, x, y, width>0, height>0. Delete leaves nodes with `zone_id=null`.
Nodes (tag `nodes`): `GET /api/canvases/{cid}/nodes?type=&zone_id=&q=` (q matches label/hostname/ip,
  case-insensitive), `POST /api/canvases/{cid}/nodes`, `GET|PATCH|DELETE /api/nodes/{id}`.
  Fields: type (NodeType enum), label(1-120), hostname, ip (validated with `ipaddress` if non-empty),
  mac (`AA:BB:CC:DD:EE:FF`, normalised upper-case, if non-empty), notes, x, y, zone_id, parent_id, meta.
  `zone_id`/`parent_id` must exist on the same canvas (422 otherwise); `parent_id != id`.
  Delete cascades its links.
Links (tag `links`): `GET /api/canvases/{cid}/links`, `POST /api/canvases/{cid}/links`,
  `GET|PATCH|DELETE /api/links/{id}`. Fields: source_id, target_id, kind (LinkKind), label, vlan_id
  (1-4094 or null), speed_mbps (>0 or null). Both ends on the same canvas, source != target (422).

## Errors
- Uniform body `{"detail": "<message>"}`; 404 for missing canvas/zone/node/link; 409 for unique
  conflicts (catch `IntegrityError`, rollback); 422 for validation (FastAPI default shape is fine).
- Use a shared helper `get_or_404(session, Model, id)` in `api/deps.py`.

## Acceptance criteria (each a pytest)
1. Full create/read/update/delete round-trip for each of the four resources.
2. Duplicate canvas name -> 409; PATCH to a duplicate name -> 409.
3. Setting `is_default` moves default flag; exactly one canvas has it afterwards.
4. Deleting a canvas removes its zones, nodes, links (query DB counts).
5. Deleting a node removes its links; deleting a zone nulls `zone_id` on its nodes.
6. Link with nodes from two different canvases -> 422; self-link -> 422.
7. Node with zone from another canvas -> 422; bad IP -> 422; MAC normalised to upper-case.
8. Zone kind=vlan without vlan_id -> 422; vlan_id 4095 -> 422.
9. Layout PUT then GET returns identical positions and viewport; PUT with a foreign node id -> 422
   and no positions changed.
10. Node list filters: `type`, `zone_id`, `q` each narrow results correctly.
11. `GET /api/openapi.json` lists tags canvases, zones, nodes, links, system and every path above.
12. Seeded demo canvas (`seed_demo`) is readable via `GET /api/canvases/{id}` with nodes and links.
13. `ruff check` and `ruff format --check` clean; existing tests still pass; `make` targets unchanged.
