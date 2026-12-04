# Seed catalog switches: TP-Link, Ubiquiti, MikroTik, Zyxel (35c2)

## Goal
Add 20 non-Netgear switch models to the built-in catalog as family YAML files under
`backend/gridhaven/catalog/models/`. Follow exactly the format and rules of the 35c1 Netgear files
(`netgear-smart.yaml` is the reference). Move the existing switch duplicates out of `builtin/`
into family files. **Slugs stay the same**, because `seed.py` and tests reference them. Backend and data only, no UI.

## Files
- Create `backend/gridhaven/catalog/models/tplink-easy-smart.yaml` (family `Easy Smart`):
  `tplink-tl-sg105e`, `tplink-tl-sg108e`, `tplink-tl-sg116e`, `tplink-tl-sg108pe`, `tplink-tl-sg1016pe`
- Create `.../models/tplink-jetstream.yaml` (family `JetStream`):
  `tplink-tl-sg2008`, `tplink-tl-sg2210p`, `tplink-tl-sg2428p`, `tplink-tl-sg3428`
- Create `.../models/ubiquiti-unifi-switch.yaml` (family `UniFi Switch`):
  `ubiquiti-usw-lite-8-poe`, `ubiquiti-usw-lite-16-poe`, `ubiquiti-usw-24-poe`,
  `ubiquiti-usw-pro-24`, `ubiquiti-usw-pro-24-poe`, `ubiquiti-usw-aggregation`
- Create `.../models/mikrotik-crs.yaml` (family `CRS`):
  `mikrotik-crs305-1g-4s-in`, `mikrotik-crs309-1g-8s-in`, `mikrotik-crs326-24g-2s`
- Create `.../models/zyxel-gs1200.yaml` (family `GS1200`): `zyxel-gs1200-5`, `zyxel-gs1200-8`
- Move `netgear-gs308` from `builtin/netgear-gs308.yaml` into `models/netgear-unmanaged.yaml`, with specs.
- Delete these files from `builtin/` once their models are in the family files: `netgear-gs308.yaml`, `tplink-tl-sg108e.yaml`,
  `tplink-tl-sg2428p.yaml`, `ubiquiti-usw-24-poe.yaml`, `ubiquiti-usw-lite-8-poe.yaml`,
  `mikrotik-crs326-24g-2s.yaml`. Leave the other `builtin/` files alone.
- Create `backend/tests/test_catalog_switches_other.py`. Update `test_catalog_switches.py` only if
  the gs308 move breaks it. Do not weaken any assertion.

## Data rules (same as 35c1)
- Every model has `kind: switch` and real front panel `groups`: rj45, `sfp`, `sfp_plus`, and combo cages
  that share numbers with the RJ45 ports they replace. Use `poe: "a-b"` ranges on the PoE ports only.
- `specs`: `form_factor` (`desktop_switch` or `rack_switch`), and `height_u: 1` exactly when
  the form factor is `rack_switch`, otherwise `0`. Also `power_type`, `power_w` (whole watts, round up), `poe_budget_w`
  whenever any port is PoE, `dimensions_mm`, `weight_kg` where the vendor states them.
- `source` is the vendor product or datasheet URL, from one of these domains: `https://www.tp-link.com/`,
  `https://static.tp-link.com/`, `https://store.ui.com/`, `https://techspecs.ui.com/`,
  `https://www.ui.com/`, `https://mikrotik.com/`, `https://www.zyxel.com/`.
- `verified: true` only when the URL states every value you entered. Otherwise set `verified: false`
  and add a YAML comment that says what is unconfirmed. Do not invent numbers. Leave out any field
  you cannot source.
- Add a short header comment per file, like the Netgear files, giving the hardware version used (for example v2, v5).

## Acceptance criteria (pytest, in the new test file)
1. A `OTHER` list of the 20 slugs above. All 20 slugs are in `loader.load_builtin()`, and they are unique.
2. Parametrized per slug: `specs` is present, `kind == "switch"`, the vendor is in {TP-Link, Ubiquiti, MikroTik, Zyxel},
   `specs.family` is set, the form factor/height_u rule holds, `source` starts with an allowed
   domain prefix, and if any group has PoE then `poe_budget_w` is set.
3. Front panel checks via `loader.expand_ports`:
   - tl-sg105e has 5 ports
   - tl-sg2428p has 28 ports, 4 of them sfp, 24 with PoE
   - tl-sg108pe has exactly 4 PoE ports
   - usw-aggregation has 8 `sfp_plus`
   - usw-pro-24 has 24 rj45 and 2 `sfp_plus`
   - crs305 has 4 `sfp_plus` and 1 rj45
   - crs309 has 8 `sfp_plus`
   - crs326 has 24 rj45 and 2 `sfp_plus`
   - gs1200-8 has 8 ports and no PoE
4. `builtin/` no longer contains the 6 moved files. `netgear-gs308` still loads, with
   `specs.family == "Unmanaged"`.
5. `GET /api/models` lists all 20 with `builtin: true` and non-null `family` and `form_factor`.
   PUT and DELETE on `/api/models/tplink-tl-sg108e` return 403.
6. `gridhaven catalog-lint` exits 0. `test_seed.py`, `test_api_models.py`, `test_api_cables.py`
   and `frontend/src/models/expand.test.ts` still pass unchanged.
7. `make lint test` (ruff, pytest, eslint, vitest) is green. No new lines over the ruff limit
   (use `# fmt: skip` on slug lists, as 35c1 does).
