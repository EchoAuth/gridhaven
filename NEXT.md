# 31d1 Cables backend

## Goal
Port-to-port cables as first-class records. Each cable is synced to one Map link, appears in the
per-port view as source `cable`, and can be traced end to end through patch panels. Backend only.

## Files
- `backend/gridhaven/models/cable.py` (new) + export in `models/__init__.py`: `Cable(TimestampMixin, Base)`,
  table `cables`: `id`, `canvas_id` FK canvases CASCADE, `a_node_id`/`b_node_id` FK nodes CASCADE,
  `a_port_key`/`b_port_key` String(48) (`group:number`), `a_side`/`b_side` String(8) `front|rear`
  default `front`, `link_id` FK links SET NULL nullable, `label` String(120) default "", `color` String(16) default "".
  UniqueConstraints `(a_node_id,a_port_key,a_side)` and `(b_node_id,b_port_key,b_side)`.
- `backend/gridhaven/migrations/versions/0009_cables.py` (new), down_revision 0008.
- `backend/gridhaven/models/port.py`: add `PortSource.cable = "cable"`; `ports.py` PRIORITY puts `cable` first.
- `backend/gridhaven/schemas/cable.py` (new) + export: `CableEnd{node_id, port_key, side="front"}`,
  `CableCreate{a: CableEnd, b: CableEnd, label="", color=""}`, `CableUpdate{label?, color?}`,
  `CableRead{id, canvas_id, a, b, link_id, label, color, created_at, updated_at}` (ends with `node_label`),
  `TraceHop{node_id, node_label, port_key, side}`, `CableTrace{hops: list[TraceHop], cable_ids: list[int], complete: bool}`.
- `backend/gridhaven/api/cables.py` (new), registered in `main.py` with the other routers (auth applies).
- `backend/gridhaven/api/ports.py`: `_view` adds one transient (not added to session) `NodePort(source=cable,
  state=up, connected_node_id=<other end>, connected_port_key=<other key>)` per cable end on this node, front side only.
- `backend/gridhaven/seed.py`: convert existing demo manual cabling to at least 3 cables, one through a
  `generic-patch-24` patch panel (switch -> panel front 1, panel rear 1 -> server). Add the panel node if absent.
- `frontend/src/api/types.ts` + `client.ts`: types and `listCables, createCable, updateCable, deleteCable, traceCable`.
- `backend/tests/test_api_cables.py` (new); extend `test_migrations.py`, `test_seed.py`; `docs/api.md` Cables section.

## API
- `GET /api/canvases/{id}/cables` -> `CableRead[]` ordered by id.
- `POST /api/canvases/{id}/cables` body `CableCreate` -> 201 `CableRead`. Validation (422 via `unprocessable`):
  both nodes on this canvas; not the same node+port+side; `port_key` exists in the node's model
  (`expand_ports`); node without `model_slug` -> 422 "node has no device model"; `side="rear"` only for
  `kind: patch_panel` models. Endpoint already used by another cable -> 409 "port already cabled".
  Sync: create `Link(kind=ethernet, label="<a_label> <a_port> - <b_label> <b_port>")` between the two nodes
  unless either node is a patch panel (then `link_id` stays null; the trace produces the logical link).
- `PATCH /api/cables/{id}` -> `CableRead`; label change updates the linked link label only if it still
  equals the auto label.
- `DELETE /api/cables/{id}` -> 204; deletes its synced link if `link_id` set.
- `GET /api/nodes/{id}/ports/{group}/{number}/trace` -> `CableTrace`. Algorithm: start at the front side
  of that port, follow its cable to the far end; if the far node is a patch panel, jump to the opposite
  side of the same port_key and follow that cable; stop at a non-panel end (`complete=true`) or a missing
  cable (`complete=false`). Guard against loops (max 16 hops). Port with no cable -> `hops=[start]`, `complete=false`.
- After a panel trace completes, ensure one Map link exists between the two non-panel endpoints
  (create on cable create when a full path now exists; label "via <panel label>"), stored on the last cable.

## Acceptance criteria
1. `ruff check`, `ruff format --check`, `pytest` pass; frontend lint, typecheck, vitest, build pass.
2. Create cable switch 1 <-> server 1: 201, a Link exists between them, both nodes' port view rows show
   `connected` and a `cable` source chip; delete cable -> 204 and that link is gone.
3. Cabling the same port end twice -> 409; unknown port_key, cross-canvas node, rear side on a switch -> 422.
4. Switch 3 -> panel front 5, panel rear 5 -> NAS 1: trace from switch 3 returns 4 hops
   (switch, panel front, panel rear, NAS), `complete=true`, and exactly one Map link switch<->NAS exists.
5. Trace through a panel with no rear cable returns `complete=false`.
6. Migration 0009 upgrades and downgrades on a temp SQLite DB; seed creates the cables idempotently.
7. Unauthenticated requests to every new route get 401.
