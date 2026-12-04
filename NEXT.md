# Catalog bonus Intel NUC (35e3c)

## Goal
Add 10 Intel NUC kits (NUC7 to NUC13) to the built-in catalog as one family file. This is a
data-only change: no schema, loader, API or UI changes. Leave `builtin/intel-nuc.yaml` (slug
`intel-nuc`) as it is, and do not reuse that slug. Do not edit any existing test.

## Files to create
1. `backend/gridhaven/catalog/models/intel-nuc.yaml`
   - top level `vendor: Intel`, `family: NUC`, `models:`. Copy the key layout from
     `hp-elitedesk-mini.yaml` exactly.
   - slugs (10), all tall "H" chassis with a 2.5" bay:
     `intel-nuc7i5bnh`, `intel-nuc7i7bnh`, `intel-nuc8i5beh`, `intel-nuc8i7beh`,
     `intel-nuc10i5fnh`, `intel-nuc10i7fnh`, `intel-nuc11pahi5`, `intel-nuc11tnhi5`,
     `intel-nuc12wshi5`, `intel-nuc13anhi5`.
   - names: `NUC 7 Home NUC7i5BNH`, `NUC 11 Pro NUC11TNHi5`, and so on (kit code at the end).
2. `backend/tests/test_catalog_nuc.py`

## Per-model content rules
- `kind: mini_pc`, `height_u: 0`.
- `groups`: a `lan` rj45 group with `count: 1` and `speed_mbps` equal to the NIC speed, plus
  a `usb` group.
- NIC speed: 1000 for NUC7, NUC8 and NUC10. 2500 for NUC11PAH (i225-V), NUC11TNH (i225-LM),
  NUC12WSH (i225-LM or i225-V) and NUC13ANH (i226-V). Set `chipset` only when the source
  page states it. If the source does not confirm 2.5G, use 1000 and add a YAML comment.
- `specs`:
  - `form_factor: mini`
  - `release_year`: NUC7 2017, NUC8 2018, NUC10 2019, NUC11 2021, NUC12 2022, NUC13 2023
  - `cpu_options`: exactly the one CPU the kit ships with (soldered), with
    cores/threads/base_ghz/boost_ghz/tdp_w
  - `ram`: DDR4 SO-DIMM, 2 slots, for NUC7 to NUC12. NUC13ANH uses DDR4-3200, 64 GB.
    `max_gb` comes from the source.
  - `storage`: `m2_nvme: 1` (plus `m2_sata` where it applies) and `bays_25: 1`
  - `nics: [{count: 1, speed_mbps: ...}]`
  - `power_type: adapter`, `power_w`
  - `vpro_amt: true` only for NUC11TNH, and only if the source says vPro
  - `video`, `usb`, `dimensions_mm` (about 117 x 112 x 51 for H chassis)
- `source`: an `https://www.intel.com/` URL (ark product page or product brief) on every
  model.
- `verified: false` on every model unless you confirmed the values against that page in this
  session.
- File header comment like the HP files: specs stay unverified until each source page is
  checked.

## Test: `backend/tests/test_catalog_nuc.py`
Mirror `test_catalog_hp_mini.py`:
- an `ALL` list of the 10 slugs, no duplicates, and `"intel-nuc"` not in `ALL`
- parametrized per slug via `loader.load_builtin()[slug]`:
  - `kind == "mini_pc"`, `specs.form_factor == "mini"`, `specs.family == "NUC"`
  - `len(cpu_options) == 1`, `ram.max_gb` set, `storage.bays_25 == 1`
  - source starts with `"https://www.intel.com/"`
  - `lan.count == sum(n.count for n in specs.nics) == 1`
  - `lan.speed_mbps == max(n.speed_mbps for n in specs.nics)`
- `loader.load_builtin()["intel-nuc"]` still exists (the old builtin is kept)
- API: `GET /api/models` lists all 10 with `builtin is True`, `form_factor == "mini"` and
  `family == "NUC"`. `PUT` and `DELETE /api/models/intel-nuc11tnhi5` return 403.
- Filters (assert with subset/membership only, never exact equality):
  - `GET /api/models?vendor=Intel` includes all 10
  - `?nic_min_mbps=2500` includes the 2.5G slugs and excludes `intel-nuc7i5bnh`
  - `?bay_25=true` includes all 10

## Acceptance criteria
- `cd backend && gridhaven catalog-lint` exits 0.
- `cd backend && ruff check . && ruff format --check . && pytest -q` all pass on the whole
  suite.
- `grep -c "slug:" backend/gridhaven/catalog/models/intel-nuc.yaml` prints 10.
- No model has `verified: true` without a `source`, and every `lan` count is 1.
- `git diff --stat` shows only the two new files plus PLAN.md. The frontend and `builtin/`
  are untouched.
