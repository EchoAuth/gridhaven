# 35e2 Proxmox spec auto-fill

Goal: the read-only Proxmox VE import also captures hardware. Accepting an imported host/guest, or
re-importing after it was accepted, writes installed specs with source `proxmox` via `apply_specs`
(`backend/gridhaven/specs.py`); manual fields are never overwritten (apply_specs already enforces it).
Backend only, no UI screen. The token secret rule is unchanged: never stored, logged or echoed.

## Files
- `backend/gridhaven/discovery/proxmox.py`: extend fetch + store, add pure helpers
- `backend/gridhaven/api/discovery.py`: apply specs in `_accept` and on re-import
- `backend/gridhaven/schemas/discovery.py`: `ProxmoxImportResult.specs_updated: int = 0`
- `frontend/src/api/types.ts`: Proxmox import result type gains `specs_updated: number`
- `backend/tests/test_proxmox.py`: extend mock handler + new tests
- `docs/api.md`: one line under the Proxmox import section about specs and `specs_updated`

## PVE endpoints (all via existing `best_effort`, failures leave specs absent, import still succeeds)
- `GET /nodes/{n}/status` -> `data.cpuinfo {model, cores, sockets, cpus}`, `data.memory {total}` (bytes)
- `GET /nodes/{n}/disks/list` -> list of `{devpath, size, type, health, model}`
- Guests: already in `/nodes/{n}/qemu|lxc` rows: `cpus`, `maxmem`, `maxdisk` (bytes)

## Mapping (pure function `specs_for(item) -> dict | None`, unit tested)
- `PveItem` gains `specs: dict | None` = `{"fields": {...}, "storage": [...] | None}`
- Host fields: `cpu_model` = cpuinfo.model (strip, max 120 chars), `cpu_cores` = cores * sockets
  (sockets default 1), `cpu_threads` = cpuinfo.cpus; if threads < cores set both to None.
  `ram_installed_gb` = round(memory.total / 1024**3, 1).
- Host storage: one row per disk, `device` = devpath, `size_gb` = round(size / 1e9, 1) (skip size<=0),
  `kind`: type "nvme" or devpath starting `/dev/nvme` -> `nvme`, "ssd" -> `sata_ssd`, "hdd" -> `hdd`,
  else `other`; `health`: "PASSED"/"OK" -> `ok`, "FAILED" -> `failed`, else `unknown`.
  If disks/list failed, storage is None (existing proxmox rows kept).
- Guest fields: `cpu_cores` = `cpu_threads` = cpus (int), `ram_installed_gb` from maxmem as above.
  Guest storage: one row `device` = "rootfs" (lxc) or "disk" (qemu), kind `other`, size from maxdisk;
  [] when maxdisk missing/0. No `cpu_model` for guests.
- NICs: not set (pass `nics=None`).
- `store_items` puts `specs` into `meta_json["proxmox"]["specs"]` (JSON-safe dict).

## Writes
- `_accept`: if host.source == "proxmox" and meta proxmox.specs present ->
  `apply_specs(session, node.id, specs["fields"], specs["storage"], None, SpecSource.proxmox)`.
- `store_items`: also load accepted proxmox hosts (status "accepted", node_id not null) keyed by
  `proxmox.key`. For an item whose key matches an accepted host whose Node still exists: do not create
  a new pending row; update that host's meta, and apply specs to its node. Count these in
  `specs_updated` (return a third value; update the caller). Pending/created/updated counts for
  other items behave exactly as today.

## Acceptance criteria (pytest, mocked PVE via existing MockTransport handler)
1. `fetch_inventory` returns specs for a host: model, cores 8 (4 cores x 2 sockets), threads 16,
   RAM 32.0 for memory.total 34359738368; two disks (nvme health PASSED -> nvme/ok, hdd health
   UNKNOWN -> hdd/unknown) mapped as above.
2. Accept the host -> `GET /api/nodes/{id}/specs` shows those values with every source `proxmox`
   and storage rows source `proxmox`.
3. Accept a qemu guest -> cores=threads=cpus, RAM from maxmem, one storage row "disk".
4. PUT manual `cpu_model` on the host node, change the mock (more RAM, new model), re-import ->
   RAM updated (source proxmox), `cpu_model` still manual value; response `specs_updated` >= 1;
   no new pending row for the accepted keys (`created` == 0).
5. `/nodes/{n}/status` and `/disks/list` returning 500 -> import 200, host accepted without specs
   (no node_specs row or all fields null), no error.
6. Existing proxmox tests still pass; secret absent from responses, logs and DB dumps.
7. `ruff check`, `ruff format --check`, `pytest` green; frontend `npm run lint`, `typecheck`,
   `test`, `build` green.

Commit: `feat: 35e2 Proxmox spec auto-fill`.
