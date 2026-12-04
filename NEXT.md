# 35e1 Agent hardware auto-fill

## Goal
The node agent reports the host's installed hardware (CPU model, cores, threads, RAM, disks, NICs)
and the server writes it into installed specs (`node_specs`, `node_storage`, `node_nics`) with
source `agent`. Manual values always win. No UI changes: the drawer Hardware section and `/hardware`
already show source chips.

## Agent (TypeScript, Node built-ins only)
- Create `agent/src/extras/hardware.ts`. Pure parsers plus a collector honouring the host root
  (`underRoot` from `collect.ts`, `cfg.hostRoot`, i.e. `GRIDHAVEN_HOST_ROOT`):
  - `parseCpuInfo(text) -> { cpu_model: string|null, cpu_cores: number|null, cpu_threads: number|null }`:
    model from first `model name` (fallback `Hardware`/`Model` for ARM); threads = count of `processor`
    lines; cores = distinct (`physical id`,`core id`) pairs, else threads.
  - `parseMemTotalGb(meminfo) -> number|null`: `MemTotal` kB / 1048576, rounded to nearest 0.5 GB.
  - `readBlockDevices(root)`: list `/sys/block/*`, skip `loop*`, `ram*`, `zram*`, `dm-*`, `md*`, `sr*`,
    `nbd*`; size_gb = `size` (512-byte sectors) * 512 / 1e9 rounded to 1 decimal, skip 0;
    kind: name `nvme*` -> `nvme`, `mmcblk*` -> `emmc`, `queue/rotational` = 1 -> `hdd`, else `sata_ssd`.
    Row `{ device, kind, size_gb }`.
  - `readNics(root)`: `/sys/class/net/*` excluding `lo` and anything without a `device` entry
    (virtual: bridges, veth, docker, tun). Row `{ name, mac, speed_mbps }`; speed from `speed`
    file only when > 0, else null; read errors on `speed` give null.
  - `createHardwareCollector(root, now?)`: returns `() => Promise<Hardware|undefined>`; returns data on
    first call and then only when 6 h have passed since the last successful send (cache timestamp in
    memory). Cap storage and nics at 64 rows each.
- `agent/src/extras/index.ts`: add `hardware?` to `Extras` and `ExtraFields`; always enabled
  (no config flag; it reads only local files). Add the job to `collectExtras`; `undefined` result
  means "omit the field".
- `agent/tests/extras.hardware.test.ts` with fixtures under `agent/tests/fixtures/hardware/`
  (x86 cpuinfo with 2 threads per core, ARM cpuinfo, meminfo, a fake sysfs tree built in a tmp dir).

## Backend
- `backend/gridhaven/api/agent.py`: `HardwareIn` (extra="ignore"): `cpu_model` str|None max 120,
  `cpu_cores`/`cpu_threads` int|None 1..1024, `ram_installed_gb` float|None 0..16384,
  `storage: list[StorageIn]` max 64, `nics: list[NicIn]` max 64 (reuse from `schemas/specs.py`).
  `ReportIn.hardware: HardwareIn | None = None`.
- `backend/gridhaven/agents.py`: add `"hardware"` to `EXTRA_KEYS`.
- `backend/gridhaven/agents_extras.py` `_run`: when `extras.get("hardware")` is set call
  `apply_specs(session, node_id, {cpu_model, cpu_cores, cpu_threads, ram_installed_gb},
  storage, nics, SpecSource.agent)`. If threads < cores from the agent, drop both counts.
  Failure stays inside the existing nested transaction (never fails the report).
- Do not touch `ram_slots_*` (agent cannot read slots without root dmidecode).

## Acceptance criteria
1. `cd agent && npm test` passes; parsers return exact values for the fixtures (e.g. x86 fixture
   with 4 cores / 8 threads gives `cpu_cores: 4, cpu_threads: 8`; 16303968 kB MemTotal gives 15.5).
2. Collector test: first call returns hardware, second call 1 h later returns `undefined`, call
   at 6 h + 1 s returns hardware again (injected `now`).
3. Block devices: `loop0`, `zram0`, `dm-0` excluded; `nvme0n1` -> nvme, `sda` rotational 1 -> hdd.
4. `backend/tests/test_agent_hardware.py`: a report with `hardware` creates `node_specs` with
   `sources` all `agent`, storage/nic rows with source `agent`; a second report with different
   disks replaces only agent rows; a manual `PUT /api/nodes/{id}/specs` value for `cpu_model`
   is not overwritten by a later report; manual storage rows survive; invalid hardware
   (threads < cores) still returns 200 and stores neither count; report without `hardware`
   leaves specs untouched.
5. `GET /api/hardware` totals include the agent-reported cores and RAM.
6. `make lint test` (ruff, pytest, eslint, vitest, agent tests, typecheck) and `npm run build` in
   `agent/` and `frontend/` are green. Update `docs/agent.md` with a "Hardware inventory" section
   (what is read, 6 h cadence, manual wins).

## Out of scope
Proxmox auto-fill (35e2), catalog additions (35e3), any frontend change.
