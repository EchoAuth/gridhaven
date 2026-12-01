# Health backend: health items, states, ingest and cert expiry

Milestone 32b1. Goal: a data model and API for per-device hardware/software health (certificates,
storage pools, PSUs, sensors, disks, containers), with a computed state ok / warn / degraded, manual
entry, bulk ingest for future plugins, and certificate expiry captured automatically by HTTPS checks.
No UI in this milestone except typed client methods (UI is 32b2).

## Data model
- `backend/gridhaven/models/health.py`: `HealthKind` StrEnum `cert|pool|psu|sensor|disk|container`;
  `HealthState` StrEnum `ok|warn|degraded|unknown`; `HealthItem(TimestampMixin, Base)` table
  `health_items`: `id, node_id` (FK nodes CASCADE, indexed), `kind`, `name` String(128) (e.g. cert CN,
  pool name, "PSU 1", "CPU temp", "/dev/sda", container name), `source` String(32) default "manual",
  `data` JSON (kind-specific, below), `state`, `detail` String(255) default "", `observed_at`
  DateTime(tz) nullable, `warn_override`/`crit_override` Float nullable. Unique
  `(node_id, kind, name, source)`. Export from `models/__init__.py`.
- Migration `backend/gridhaven/migrations/versions/0013_health_items.py` (revises 0012).

## State rules (`backend/gridhaven/health.py`, pure function `evaluate(kind, data, warn, crit, now)
  -> (state, detail)`; override thresholds replace defaults)
- cert `{expires_at, issuer?, subject?}`: degraded if expired or < crit days (default 7), warn < 30.
- pool `{used_pct, status: online|degraded|faulted, last_scrub_at?}`: degraded if status != online or
  used_pct >= 90; warn if used_pct >= 80 or last scrub older than 35 days.
- psu `{status: ok|failed|absent, watts?}`: failed -> degraded; absent -> warn.
- sensor `{type: temp|fan, value, unit}`: temp warn >= 70, degraded >= 85; fan value 0 -> degraded.
- disk `{smart: passed|failed|unknown, wear_pct?, reallocated?, temp_c?}`: failed -> degraded;
  wear_pct >= 90 or reallocated > 0 -> warn; wear_pct >= 98 -> degraded.
- container `{health: healthy|unhealthy|starting|none, status?}`: unhealthy -> degraded; starting -> warn.
- Missing/invalid fields -> `unknown` with detail. `detail` is a short human sentence
  ("expires in 12 days", "pool 84% used").
- Items with `observed_at` older than 24 h (non-manual sources) get state `unknown`, detail "stale".

## API (`backend/gridhaven/api/health_items.py`, `router = APIRouter(tags=["health"])`, add to
  `protected` in `main.py`; schemas in `backend/gridhaven/schemas/health.py`, export them).
  Do NOT touch the existing liveness `/api/health` route.
- `GET /api/health-items?canvas_id=&node_id=&kind=&problems=1` -> `list[HealthItemOut]`
  (`id, node_id, kind, name, source, data, state, detail, observed_at, warn_override, crit_override,
  updated_at`). State is re-evaluated at read time (so cert days count down without writes).
- `GET /api/health-items/summary?canvas_id=&problems=1` -> `list[HealthDeviceGroup]`:
  `{node_id, node_name, node_type, canvas_id, canvas_name, state (worst of items), counts:
  {ok, warn, degraded, unknown}, items: list[HealthItemOut]}`, ordered worst state first then name.
  `problems=1` keeps only items with state warn/degraded and drops empty groups. Fixed query count.
- `POST /api/health-items` (manual, `source` forced "manual") -> 201; 404 unknown node; 409 duplicate;
  422 invalid kind or data not matching the kind's pydantic data schema.
- `PATCH /api/health-items/{id}` (name, data, overrides) and `DELETE /api/health-items/{id}` -> 204.
- `POST /api/nodes/{id}/health/observations` body `{source, items: [{kind, name, data,
  observed_at?}]}`: upsert by `(node, kind, name, source)`, `source` must not be "manual" (422),
  max 500 items; returns `{created, updated}`. This is the plugin hook.

## Cert capture from checks
- In `checks/probes.py`, after an `http` check with an `https://` target returns (up or down), call
  `fetch_cert_info(host, port)` (new, in `backend/gridhaven/checks/certs.py`): stdlib `ssl` with
  `CERT_NONE`, `getpeercert(binary_form=True)`, parse with `cryptography.x509` -> `{expires_at,
  issuer, subject}`; timeout = check timeout; errors return None. Rate-limit to once per 6 h per check
  (in-memory dict). Scheduler upserts a `cert` item on the check's node with `source="check"`,
  name = hostname:port. Never fail the check because of cert parsing.

## Seed and client
- Demo seed: add ~10 items across 3 demo devices covering every kind and all three states.
- Frontend: types `HealthItem`, `HealthDeviceGroup`, `HealthKind`, `HealthState` in
  `frontend/src/api/types.ts`; `api.health.list/summary/create/update/remove/ingest` in
  `frontend/src/api/client.ts`; tests in `client.test.ts`. Add endpoints to `docs/api.md`.

## Tests (`backend/tests/test_health.py`, `backend/tests/test_api_health_items.py`)
- `evaluate` per kind: each threshold edge, overrides, invalid data -> unknown, stale -> unknown.
- API: CRUD, 404/409/422 cases, filters, problems=1, summary ordering and worst-state, fixed query
  count (3 vs 30 nodes, `before_cursor_execute` counter), 401 without session, ingest upsert counts
  and manual-source rejection, cert countdown with monkeypatched `_now()`.
- `fetch_cert_info` against a local `ssl` server using a self-signed cert generated in the test via
  `cryptography`; scheduler upsert with the probe mocked; rate limit honoured.
- Migration upgrade/downgrade round trip (follow existing migration tests).

## Acceptance
- `ruff check`, `ruff format --check`, `pytest` pass in `backend/`; `npm run lint`, `npm run
  typecheck`, `npx vitest run`, `npm run build` pass in `frontend/`.
- With the demo seed, `GET /api/health-items/summary` returns groups with ok, warn and degraded items,
  and `?problems=1` returns only warn/degraded ones. `/api/health` still returns liveness JSON.
