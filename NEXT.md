# 35e3a Catalog-independent model filter tests

## Goal
Milestone 35e3 (HP Mini + Intel NUC catalog) failed validation twice. New built-in models with 2.5 GbE NICs
broke `backend/tests/test_api_models_filters.py`, because `test_bay_and_nic` and `test_combined` expect the
exact list `["acme-fast"]`. Rewrite those assertions so adding built-in catalog entries can never break them.
Change tests only. Do not change application code or catalog YAML.

## Files to change
- `backend/tests/test_api_models_filters.py` (only this file)

## Changes
1. Add a helper:
   ```python
   def slugs(res) -> set[str]:
       return {i["slug"] for i in ids(res)}
   ```
2. `test_bay_and_nic`:
   - Keep the two `user_model` calls (`acme-fast` 2500/bay 1, `acme-slow` 1000/bay 1).
   - `bay_25=true`: keep `res and all(i["has_25_bay"] for i in res)`, and also assert
     `{"acme-fast", "acme-slow"} <= slugs(...)`.
   - `nic_min_mbps=2500`: assert every row has `max_nic_mbps >= 2500`, `"acme-fast" in got`, and
     `"acme-slow" not in got`.
3. `test_combined`:
   - `bay_25=true` + `nic_min_mbps=2500`: every row has `has_25_bay` and `max_nic_mbps >= 2500`,
     `"acme-fast" in got`, and `"acme-nobay" not in got`.
   - Replace `vendor=lenovo, kind=switch -> []` with a check that cannot become stale: every returned row has
     vendor `Lenovo` (case-insensitive) and kind `switch`. Check first that the list rows expose `kind`. If they
     don't, keep the existing `== []` assertion, since Lenovo switches are not planned.
4. `test_facets`: leave as is. It checks only that vendors are present, which still holds when more are added.
5. Leave the other tests alone unless they assert an exact count or an exact list of built-in slugs. Fix any
   that do in the same way.
6. Scan `backend/tests/test_api_models.py` and `backend/tests/test_catalog*.py` for exact-equality assertions on
   catalog-wide list results, such as `len(...) ==` over `/api/models`, or `== [...]` of built-in slugs from a
   filter. Convert any you find to membership or predicate checks. Exact counts inside one family's own seed
   test, for example `test_seed_count`, are fine. Leave them.

## Self-check (optional, not committed)
Before finishing, confirm the new tests survive a new built-in. Temporarily drop a copy of a Lenovo model with
`slug: zz-probe`, `nics: [{count: 1, speed_mbps: 2500}]` and `bays_25: 1` into
`backend/gridhaven/catalog/models/zz-probe.yaml`. Run the filters test and confirm it passes, then delete the
file. If the loader caches built-ins between tests, skip this step and say so in your report.

## Commands (run only these; the full suite takes 6 to 11 minutes)
- `cd backend && ruff check tests/test_api_models_filters.py && ruff format --check tests/`
- `cd backend && pytest -q tests/test_api_models_filters.py tests/test_api_models.py tests/test_catalog*.py`

## Acceptance criteria
1. `git diff --stat` touches only test files under `backend/tests/` (plus PLAN.md/NEXT.md).
2. No assertion in `test_api_models_filters.py` compares a filtered `/api/models` result to an exact list or
   exact length that includes built-in models.
3. `test_bay_and_nic` still fails if the `nic_min_mbps` filter is ignored, because `acme-slow` would appear. It
   also still fails if the `bay_25` filter is ignored, because `acme-nobay` would appear in `test_combined`.
4. `ruff check` and `ruff format --check` are clean for `backend/tests/`.
5. The targeted pytest command above passes.
6. `catalog-lint` still passes: `cd backend && python -m gridhaven.cli catalog-lint` (or the existing
   `gridhaven catalog-lint` entry point).

## UI
None. No screenshots needed.
