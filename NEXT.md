# Catalog bonus HP Mini (35e3b)

## Goal
Add 12 HP business mini PCs to the built-in catalog as two family files, data only.
No schema, loader, API or UI changes. Must not break any existing test (35e3a made the
model filter tests catalog-independent; do not edit them).

## Files to create
1. `backend/gridhaven/catalog/models/hp-prodesk-mini.yaml`
   - top level `vendor: HP`, `family: ProDesk Mini`, `models:` (same layout as
     `dell-optiplex-micro.yaml`, which is the reference for every key).
   - slugs (8): `hp-prodesk-400-g3-mini`, `hp-prodesk-400-g4-mini`, `hp-prodesk-400-g5-mini`,
     `hp-prodesk-400-g6-mini`, `hp-prodesk-600-g3-mini`, `hp-prodesk-600-g4-mini`,
     `hp-prodesk-600-g5-mini`, `hp-prodesk-600-g6-mini`.
2. `backend/gridhaven/catalog/models/hp-elitedesk-mini.yaml`
   - `vendor: HP`, `family: EliteDesk Mini`, slugs (4): `hp-elitedesk-800-g3-mini`,
     `hp-elitedesk-800-g4-mini`, `hp-elitedesk-800-g5-mini`, `hp-elitedesk-800-g6-mini`.
3. `backend/tests/test_catalog_hp_mini.py`

Names: `ProDesk 400 G3 Mini`, `EliteDesk 800 G6 Mini`, etc. Do not touch `builtin/` or other
family files.

## Per-model content rules
- `kind: mini_pc`, `height_u: 0`.
- `groups`: `lan` rj45, `count: 1`, `speed_mbps: 1000` (on-board NIC only), plus a `usb` group.
  Flex IO options (second NIC, serial, DP/HDMI/VGA, USB-C) go in a YAML comment above the
  model, never in `groups` or `specs.nics`.
- `specs`: `form_factor: mini`, `release_year` (G3 2017, G4 2018, G5 2019, G6 2020),
  `cpu_options` with 2 to 4 real T-series CPUs of that generation (G3 7th gen, G4 8th gen,
  G5 9th gen, G6 10th gen; cores/threads/base/boost/tdp_w 35), `ram` (DDR4, 2 slots,
  max_gb: 32 for G3/G4, 64 for G5/G6 unless the source says otherwise, speed_mts),
  `storage` (m2_nvme, bays_25 where the model has the 2.5" bay), `nics: [{count: 1,
  speed_mbps: 1000}]` with `chipset` only if the source states it, `power_type: adapter`,
  `power_w`, `vpro_amt: true` only on 600/800 where the source says vPro, `video`, `usb`,
  `dimensions_mm` (approx 177 x 175 x 34).
- `source`: an `https://support.hp.com/` or `https://www.hp.com/` URL (QuickSpecs or product
  support page) per model. `verified: false` on every model unless you actually confirmed
  the values against that page in this session. Do not invent a source for verified: true.
- File header comment like the Dell file: specs unverified until each source page is checked.

## Test: `backend/tests/test_catalog_hp_mini.py`
Mirror `test_catalog_seed.py`:
- `PRODESK` and `ELITEDESK` slug lists, `ALL` of length 12 with no duplicates.
- parametrized per slug via `loader.load_builtin()[slug]`: `kind == "mini_pc"`,
  `specs.form_factor == "mini"`, `specs.family` is `ProDesk Mini` / `EliteDesk Mini`,
  `cpu_options` non-empty, `ram.max_gb` set, `len(nics) >= 1`, source starts with
  `("https://support.hp.com/", "https://www.hp.com/")`, `lan` group count equals
  `sum(n.count for n in specs.nics)` and equals 1.
- API: `GET /api/models` contains all 12 with `builtin is True`, `form_factor == "mini"`,
  `family` set; `PUT` and `DELETE /api/models/hp-elitedesk-800-g4-mini` return 403.
- Filter: `GET /api/models?vendor=HP` (use the same query params the existing filter API
  supports; check `tests/test_api_models_filters.py`) returns all 12.

## Acceptance criteria
- `cd backend && gridhaven catalog-lint` exits 0.
- `cd backend && ruff check . && ruff format --check . && pytest -q` all pass (whole suite,
  including `test_catalog_seed.py`, `test_api_models_filters.py`, `test_catalog*.py`).
- `grep -c "slug:"` gives 8 for the ProDesk file and 4 for the EliteDesk file.
- No model in either file has `verified: true` without a `source`; every `lan` count is 1.
- Frontend untouched: `git diff --stat` shows only the three new files (plus PLAN.md).
