# Seed catalog: ThinkCentre Tiny and OptiPlex Micro (35b)

## Goal
Add real hardware specs for two mini-PC families as family YAML files under the existing
catalog, so `/api/models` lists them with specs. Data only: no schema, API or UI changes.

## Files
- Create `backend/gridhaven/catalog/models/lenovo-thinkcentre-tiny.yaml`
  (`vendor: Lenovo`, `family: ThinkCentre Tiny`)
- Create `backend/gridhaven/catalog/models/dell-optiplex-micro.yaml`
  (`vendor: Dell`, `family: OptiPlex Micro`)
- Delete `backend/gridhaven/catalog/models/.gitkeep`
- Create `backend/tests/test_catalog_seed.py`
- Append a short "Built-in catalog" section to `docs/pages.md` (Models section): families
  included, and how `verified` and `source` are used.

Use the family-file format that `loader.parse_family_file` reads (keys `vendor`, `family`,
`models`; each model has `slug`, `name`, `kind`, `height_u`, `groups`, `specs`). Do not
put `vendor` in a model item. Validation lives in `gridhaven/catalog/schema.py` (`ModelSpecs`).

## Models (slug = filename-safe, unique across the whole catalog)
Lenovo, `kind: mini_pc`, `form_factor: tiny`: `lenovo-m700-tiny`, `lenovo-m900-tiny`,
`lenovo-m710q`, `lenovo-m910q`, `lenovo-m910x`, `lenovo-m715q`, `lenovo-m720q`,
`lenovo-m920q`, `lenovo-m920x`.
Dell, `kind: mini_pc`, `form_factor: micro`: `dell-optiplex-3050-micro`, `-5050-`, `-7050-`,
`-3060-`, `-5060-`, `-7060-`, `-3070-`, `-5070-`, `-7070-`, `-3080-`, `-5080-`, `-7080-`,
`-3090-`, `-5090-`, `-7090-`, `-7010-`, `-7020-` (all `dell-optiplex-<n>-micro`). 26 models total.

Per model `specs`: `release_year`, `cpu_options` (each supported CPU tier with cores, threads,
base/boost GHz, TDP; at least the lowest and highest SKU), `ram` (type, slots, max_gb,
speed_mts), `storage` (m2_nvme, m2_sata, bays_25, pcie where present, e.g. M720q/M920x
riser), `nics` (onboard NIC count, speed, chipset), `video`, `usb` (short text like
"6x USB-A 3.1, 1x USB-C"), `power_w` (adapter wattage), `power_type: adapter`, `vpro_amt`
(true only for vPro SKUs/models, e.g. M9xx, OptiPlex 7xxx), `dimensions_mm`, `weight_kg`,
`source`, `verified`.

Front panel `groups`: `{id: lan, type: rj45, count: <onboard NICs>, speed_mbps: 1000}` plus
`{id: usb, type: usb, count: <total USB-A ports>}`; no PoE.

## Sourcing rules (important, honesty over completeness)
- `source` is the vendor spec page for that exact model: Lenovo PSREF
  (`https://psref.lenovo.com/...`) or Dell (`https://www.dell.com/...` spec sheet / technical
  guidebook). Never a forum, retailer or wiki.
- Set `verified: true` only if you actually opened that page this session and the values
  match it. If you cannot reach the web, fill values you are confident of, keep the vendor
  URL as `source`, set `verified: false`, and omit any field you are unsure of rather
  than guessing. Say in your commit message which models are verified.
- No field may contradict another (threads >= cores, boost >= base).

## Acceptance criteria
1. `cd backend && gridhaven catalog-lint` exits 0 and reports at least 26 more models than
   before (built-ins + families).
2. `test_catalog_seed.py`: all 26 slugs above exist in `loader.load_builtin()`; each has
   `specs.family` set, `form_factor` as listed, a non-empty `cpu_options`, `ram.max_gb`,
   at least one `nics` entry, and a `source` starting with `https://psref.lenovo.com/`
   or `https://www.dell.com/`.
3. Test: every model with `verified: true` has a `source` (already enforced; assert anyway).
4. Test: `GET /api/models` lists the new slugs with `builtin: true`, `family`,
   `form_factor` and `ram_max_gb` filled (use the existing API test client fixture).
5. Test: `PUT`/`DELETE` on `lenovo-m920q` is rejected as read-only like other built-ins.
6. `ruff check`, `ruff format --check`, full `pytest`, and frontend `npm run lint`,
   `npm run typecheck`, `npm test`, `npm run build` all pass (frontend untouched but must
   stay green; if a frontend test counts catalog models, update it).

## Out of scope
Switch catalog (35c), any UI (35d), HP Mini / Intel NUC (35e).
