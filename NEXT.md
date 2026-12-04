# Seed catalog switches: Netgear (35c1)

## Goal
Add 20 Netgear switch models to the built-in catalog. Each needs its real front panel (port groups)
and the specs from Netgear's own datasheet or product page. Backend data and tests only, no UI work.

## Models (slug = `netgear-` + lowercase model)
- `backend/gridhaven/catalog/models/netgear-unmanaged.yaml` (family "Unmanaged"):
  GS105, GS108, GS305, XS505M, XS508M
- `backend/gridhaven/catalog/models/netgear-plus.yaml` (family "Plus"):
  GS108E, GS116E, GS308E, GS308EP, GS316EP, GS110EMX, XS708E, MS108EUP
- `backend/gridhaven/catalog/models/netgear-smart.yaml` (family "Smart"):
  GS324TP, GS724T, GS748T, XS712T, MS510TX, MS510TXPP, MS510TXUP
Use the hardware revision that is current on the Netgear page (for example GS108 v4 or GS308E). If two
revisions differ in port layout, use the current one and add a `# vN` comment. Do not touch
`catalog/builtin/netgear-gs308.yaml`. GS308 is not in this list, so the slugs do not clash.

## Format (same file shape as `lenovo-thinkcentre-tiny.yaml`, schema in `catalog/schema.py`)
- `kind: switch`. Use `height_u: 0` and `specs.form_factor: desktop_switch` for desktop units, and
  `height_u: 1` with `rack_switch` for rack units.
- Groups:
  - Copper ports: `id: lan`, `type: rj45`. Set `speed_mbps` to the max speed (1000, 2500, 5000, 10000).
    If the ports have mixed speeds, use one group per speed (`lan`, `mg2500`, `mg10g` ...) with
    contiguous `start`.
  - Cages: `sfp` (1G) and `sfp_plus` (10G) groups numbered as on the chassis.
  - Combo ports: a `sfp_plus`/`sfp` group that reuses the copper port's number. The schema allows this
    because the clash check is per type.
  - Use `rows: 2, numbering: odd_top` only when the chassis really stacks the ports in two rows
    (24/48 port units).
  - Set `poe` to the exact PoE port range from the datasheet (e.g. "1-4"). Leave it empty when there is
    no PoE.
- specs: `family`, `form_factor`, `release_year` (only if stated), `nics` left empty, `power_w` (max power
  consumption), `power_type` (`adapter` or `internal`), `poe_budget_w` (required when any group has PoE),
  `dimensions_mm`, `weight_kg`, `source` (https URL on netgear.com or downloads.netgear.com),
  and `verified`.
- **Accuracy rule (BRIEF)**: take every number from the Netgear datasheet or product page. Fetch it with
  the web tools.
  - Set `verified: true` only if you read the page. Otherwise set `verified: false` and leave unknown
    fields out. Never guess.
  - Port counts and PoE ranges must be right even when `verified: false`. If a count is unclear, read
    the datasheet again.
  - Keep the header comment that states the verification status.

## Tests: `backend/tests/test_catalog_switches.py`
- `NETGEAR` list of the 20 slugs. Check that `len(set(NETGEAR)) == 20` and that each slug is in
  `loader.load_builtin()`.
- Parametrized per slug:
  - `kind == "switch"`, `vendor == "Netgear"`, `specs.family` is in {"Unmanaged", "Plus", "Smart"}.
  - `form_factor` is in (`desktop_switch`, `rack_switch`), and `height_u` is 1 exactly when the form
    factor is `rack_switch`.
  - `specs.source` starts with `https://www.netgear.com/` or `https://www.downloads.netgear.com/`.
  - If any group has a non-empty `poe`, then `specs.poe_budget_w` is set.
- Spot checks on the front panel, using `loader.expand_ports(model)`. Use the datasheet values
  for these:
  - total ports of GS105, GS748T, GS324TP
  - number of PoE ports on GS308EP and GS316EP
  - count of `sfp`/`sfp_plus` ports on GS748T and XS712T
- `GET /api/models` lists all 20 slugs with `builtin: true` and a non-empty `family`, and
  `form_factor` is set.
- `PUT` and `DELETE` on `/api/models/netgear-gs108` return 403.

## Docs
`docs/pages.md`: extend the "Built-in catalog" sentence to mention the Netgear unmanaged, Plus and
Smart switch families.

## Acceptance criteria
1. These all pass in `backend/`:
   - `ruff check .`
   - `ruff format --check .`
   - `pytest` (including the existing `test_catalog*.py`)
   - `gridhaven catalog-lint` (or the CI equivalent)
2. `loader.load_builtin()` loads all 20 new slugs with no duplicate-slug error. The existing 26
   server models are still present.
3. Every new entry has an https `source` on a Netgear domain. Every `verified: true` entry has a
   source (enforced by the schema).
4. The frontend `npm run lint && npm run typecheck && npm test && npm run build` is still green. No
   frontend changes are expected.
5. Commit message: `feat: Seed catalog: Netgear switches (35c1)`.
