# Device installed specs backend (35a2)

## Goal
Each node keeps its own installed hardware (CPU, RAM, storage, NICs) next to its catalog model, with a
source label per field (manual/agent/proxmox/snmp). Fleet-wide totals and rows via `/api/hardware` + CSV.
Backend + typed client only; no UI screen (UI is 35d, auto-fill is 35e).

## Files
- `backend/gridhaven/models/specs.py` (new): `SpecSource` enum `manual|agent|proxmox|snmp`;
  `NodeSpec` (node_id PK/FK cascade, cpu_model str|None, cpu_cores int|None, cpu_threads int|None,
  ram_installed_gb float|None, ram_slots_total int|None, ram_slots_free int|None, sources_json JSON
  `{field: source}`, updated_at); `NodeStorage` (id, node_id FK cascade, device str e.g. `nvme0n1`,
  kind `nvme|sata_ssd|hdd|emmc|other`, size_gb float, health `ok|warn|failed|unknown`, source);
  `NodeNic` (id, node_id FK cascade, name, mac str|None normalised lower-colon, speed_mbps int|None, source).
  Export all from `models/__init__.py`.
- `backend/gridhaven/migrations/versions/0028_node_specs.py` (revises `0027`): the three tables, index on node_id.
- `backend/gridhaven/schemas/specs.py` (new) + re-export in `schemas/__init__.py`.
- `backend/gridhaven/api/specs.py` (new): router `/nodes/{node_id}/specs` tag `hardware`, and router
  `/hardware` tag `hardware`. Register both on `protected` in `main.py`.
- `frontend/src/api/types.ts` + `client.ts`: `getNodeSpecs(nodeId)`, `putNodeSpecs(nodeId, body)`,
  `listHardware(params)`, `hardwareCsvUrl(params)`; tests in `client.test.ts`.
- `backend/tests/test_api_specs.py`, `backend/tests/test_api_hardware.py` (new).
- `docs/api.md`: "Hardware" section for both endpoints.

## API shapes
`GET /api/nodes/{id}/specs` -> 200 (404 unknown node; empty spec if none stored):
```
{ "node_id": 3, "model_slug": "lenovo-m920q"|null,
  "cpu_model": "i5-8500T"|null, "cpu_cores": 6, "cpu_threads": 6,
  "ram_installed_gb": 32, "ram_slots_total": 2, "ram_slots_free": 0,
  "sources": {"cpu_model": "manual", ...},          // only for non-null fields
  "storage": [{"id":1,"device":"nvme0n1","kind":"nvme","size_gb":512,"health":"ok","source":"manual"}],
  "nics": [{"id":1,"name":"eno1","mac":"aa:bb:cc:dd:ee:ff","speed_mbps":1000,"source":"manual"}],
  "updated_at": "..."|null }
```
`PUT /api/nodes/{id}/specs` body = same scalar fields (all optional) + optional `storage`/`nics` lists
(without id/source). Semantics: fields present in body are set with source `manual` (null clears field and
its source); fields absent are untouched. If `storage` is given, replace only rows with source `manual`;
same for `nics`. Non-manual rows are kept. Returns the GET shape.
Validation -> 422: cores/threads 1..1024, threads >= cores, ram_installed_gb 0..16384, slots_free <= slots_total,
size_gb > 0, kind/health enums, MAC must parse (accept `-` or `:` separators, store lower-colon).
Internal helper `apply_specs(session, node_id, fields: dict, storage, nics, source: SpecSource)` in
`gridhaven/specs.py` (new) used by PUT and reusable by 35e; a non-manual source never overwrites a field
whose current source is `manual`.

`GET /api/hardware?zone_id=&tag=&sort=name|cores|ram|storage&dir=asc|desc` ->
```
{ "totals": {"devices": 4, "with_specs": 3, "cores": 18, "threads": 24, "ram_gb": 96, "storage_gb": 2048},
  "rows": [{"node_id","name","canvas_id","zone_id","model_slug","cpu_model","cpu_cores","cpu_threads",
            "ram_installed_gb","ram_slots_free","storage_gb","storage_count","nic_count"}] }
```
Rows: every node of type server/host-like plus any node with a spec row (all nodes is acceptable if simpler,
but totals count only nodes with specs). `GET /api/hardware.csv` same filters, `text/csv`,
`Content-Disposition: attachment; filename="hardware.csv"`, header row = row keys above.

## Acceptance criteria
1. `alembic upgrade head` then `downgrade -1` works; `test_migrations.py` still passes.
2. GET on a node with no specs returns 200 with all nulls and empty lists; unknown node 404.
3. PUT partial update leaves absent fields untouched; null clears field and its source entry.
4. PUT storage list replaces manual rows only; an `agent` row inserted via `apply_specs` survives.
5. `apply_specs(..., source=agent)` does not overwrite a `manual` field, but fills null fields with source `agent`.
6. All validation cases above return 422; MAC `AA-BB-CC-DD-EE-FF` stored as `aa:bb:cc:dd:ee:ff`.
7. Deleting a node deletes its spec, storage and NIC rows.
8. `/api/hardware` totals match the seeded rows; sort and zone/tag filters work; CSV has header + one line per row.
9. Both endpoints require auth (401 without session) and work read-only via share key for GET.
10. `ruff check`, `ruff format --check`, `pytest`, frontend `lint`, `typecheck`, `vitest`, `build` all green.
11. Commit: `feat: 35a2 Device installed specs backend`.
