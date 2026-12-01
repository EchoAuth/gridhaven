# Bonds backend (31d3a)

## Goal
Group cables that run directly between the same two devices into a bond (LAG). A bond owns exactly one Map
link, replacing its members' own links. This milestone is backend, typed client and docs only, with no UI.

## Files
- `backend/gridhaven/models/bond.py` (new), `models/__init__.py`: model `Bond(TimestampMixin, Base)`, table
  `bonds`: `id`, `canvas_id` (FK canvases CASCADE), `a_node_id`, `b_node_id` (FK nodes CASCADE, stored with
  `a_node_id < b_node_id`), `name` String(40), `mode` String(16) (`lacp` | `static` | `active-backup`, default
  `lacp`), `link_id` (FK links SET NULL, nullable).
- `models/cable.py`: add `bond_id` (FK bonds, SET NULL, nullable, default None).
- `migrations/versions/0010_bonds.py` (new): create `bonds`, add `cables.bond_id` (use batch_alter_table for
  SQLite) and include a downgrade. Extend `tests/test_migrations.py`.
- `schemas/bond.py` (new), `schemas/__init__.py`: `BondCreate{name (1-40), mode, cable_ids: list[int]}`,
  `BondUpdate{name?, mode?, cable_ids?}`, `BondRead{id, canvas_id, a_node_id, b_node_id, name, mode, link_id,
  cable_ids (sorted), created_at, updated_at}`.
- `schemas/cable.py`: `CableRead.bond_id: int | None`.
- `schemas/canvas.py`: `LinkRead` gains `bond_id: int | None` and `member_count: int` (0 when not a bond link).
  Add a viewonly `Link.bond` relationship (primaryjoin `Bond.link_id == Link.id`, uselist=False) with
  properties `bond_id` and `member_count` so `from_attributes` keeps working everywhere links are serialized.
- `api/bonds.py` (new), registered in `main.py`; `api/cables.py`; `api/links.py`.
- `frontend/src/api/types.ts`, `client.ts`: `Bond`, `BondCreate`, `BondUpdate`, `bond_id` on `Cable`,
  `bond_id` and `member_count` on `Link`; client methods `listBonds`, `createBond`, `updateBond`, `deleteBond`.
- `docs/api.md`: a "Bonds" section after "Cables".
- `backend/tests/test_api_bonds.py` (new).

## API
- `GET /api/canvases/{canvas_id}/bonds` returns `BondRead[]` ordered by id, or 404 for an unknown canvas.
- `POST /api/canvases/{canvas_id}/bonds` (session required) returns 201 `BondRead`. Validation:
  - 422 if there are fewer than 2 distinct cable ids, a cable is missing or on another canvas, or a cable has
    a patch-panel end.
  - 422 if the cables do not all join the same unordered node pair.
  - 409 `cable already in a bond` if any cable already belongs to a bond.
  - On success, delete each member's synced link and set its `link_id = None`. Create one link with kind
    ethernet and `label = "<name> (<n>x)"` between the pair, and set `bond.link_id` and each cable's `bond_id`.
- `PATCH /api/bonds/{id}`:
  - `name` and `mode` update the bond. A changed name relabels the bond link.
  - `cable_ids` replaces the member set under the same rules. A removed member gets a fresh synced link with
    the cable auto label, the same as cable create. Update the `(nx)` count in the link label.
- `DELETE /api/bonds/{id}` returns 204. It deletes the bond link and restores one auto-labelled link per
  former member.
- Changes to `api/cables.py`:
  - Deleting a member cable removes it from its bond. If fewer than 2 members remain, dissolve the bond:
    restore the last member's own link, delete the bond and its link.
  - Otherwise update the `(nx)` label.
- Changes to `api/links.py`: `DELETE /api/links/{id}` on a bond link returns 409 `link belongs to a bond`.
  `GET /api/canvases/{id}` detail links include `bond_id` and `member_count`.
- Share keys can GET bonds but get 403 on every write, matching how cables behave.

## Acceptance criteria (pytest, in-memory DB like test_api_cables.py)
1. Two cables switch to server give 2 links. Bonding them leaves exactly 1 link between the pair, with
   `member_count == 2` and `bond_id` set. Both cables report `bond_id` and `link_id is None`.
2. Bonding cables between different node pairs returns 422, and so does a single cable or a cable with a
   patch-panel end. Reusing a bonded cable returns 409.
3. PATCH name relabels the link to `"<name> (2x)"`. PATCH `cable_ids` with 3 cables gives `(3x)`.
   Shrinking back to 2 restores the dropped cable's own link.
4. DELETE bond gives 204 and the pair has one auto-labelled link per cable again.
5. Deleting one of two member cables dissolves the bond. The remaining cable has its own link, there are 0
   bonds, and there is no orphan link.
6. DELETE on a bond link returns 409. GET bonds with a share key returns 200, and POST returns 403.
7. Migration upgrade then downgrade then upgrade succeeds. The existing cable, port and seed tests still pass.
8. `make lint`, `make test`, frontend `npm run lint`, `npm run typecheck` and `npm test` all pass.

Commit: `feat: 31d3a Bonds backend`.
