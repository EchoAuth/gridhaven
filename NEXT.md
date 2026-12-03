# Fleet backend (34g1)

## Goal
One read endpoint that gives the coming Fleet page (34g2) everything per agent in a single call,
so 100 agents never cost 100 requests. Backend only; no UI in this milestone.

## Files
- Create `backend/gridhaven/api/fleet.py` (router `prefix="/fleet"`, tag `agents`).
- Create `backend/gridhaven/schemas/fleet.py` (`FleetRow`, `FleetSpark`, `FleetCounters`, `FleetOut`).
- Change `backend/gridhaven/main.py`: `protected.include_router(fleet.router)` next to the agents routers.
- Change `frontend/src/api/types.ts` and `frontend/src/api/client.ts`: types and `api.fleet.list(params)`.
- Create `backend/tests/test_fleet.py`; extend `frontend/src/api/client.test.ts` with one case.
- Change `docs/api.md` (Agents section): document `GET /api/fleet`.
Reuse `list_agents` helpers in `api/agents.py` (`_overview`, latest-metric subquery, `flush_pending`,
`SEVERITY`); move shared bits into a small function instead of copying them.

## API
`GET /api/fleet?zone_id=&tag=&status=&problems=` (session, API token or share key, like `/api/agents`)
- `status`: `online` | `offline` | `ok` | `warn` | `degraded` | `unknown`; other values 422.
- `tag`: exact match against the agent token's `tags`; `zone_id`: node's zone; `problems=true` keeps warn/degraded.
- Response:
```
{ "counters": {"total", "online", "offline", "problems", "need_updates"},
  "rows": [ { ...AgentOverview fields (id, name, hostname, version, last_seen_at, node_id, online,
              os, canvas_id, latest, health, problems, errors),
              "tags": [str], "zone_id": int|null, "zone_name": str|null,
              "load1": float|null, "cpu_pct": float|null, "mem_pct": float|null,
              "disk_pct": float|null (max used_pct of latest disks), "uptime_s": int|null,
              "containers_up": int|null, "containers_total": int|null,
              "updates_pending": int, "updates_security": int,
              "cert_days_min": int|null,
              "spark": {"cpu": [float|null], "mem": [float|null]} } ] }
```
- `counters` are computed over the filtered rows. `need_updates` = rows with `updates_pending > 0`.
- Containers: health items `kind=container, source=agent` on the node; up = `data.state == "running"`.
  Both null when the node has no such items.
- `cert_days_min`: smallest whole days until `data.expires_at` over `kind=cert, source=agent` items
  (negative when expired); null when none have an expiry.
- Updates: count of `PendingUpdate` rows for the node (any source); `updates_security` where `security`.
- Spark: last 24 h in exactly 24 hourly buckets, oldest first, average of raw samples, falling back to
  5 min rollups where raw is purged; null for an empty bucket. Build all sparks with ONE grouped query
  over raw metrics plus ONE over rollups (no per-agent queries).
- Sort as `/api/agents`: degraded, warn, unknown, ok, then name case-insensitive.
- Leave `outdated` out; 34h adds it.

## Acceptance criteria (pytest in `test_fleet.py`)
1. No agents: 200 `{"counters": {all 0}, "rows": []}`.
2. Two agents with metrics: row fields match latest sample; `disk_pct` is the max disk; sort order correct.
3. Spark has length 24 for cpu and mem; a sample 30 min ago lands in the last bucket; empty buckets are null;
   a bucket covered only by a 5 min rollup uses the rollup average.
4. Containers 2 running + 1 exited gives 2/3; cert expiring in 10 days gives 10; 3 pending updates with
   1 security gives 3/1.
5. Filters: `tag`, `zone_id`, `status=offline`, `problems=true` each narrow rows and counters; `status=bogus` 422.
6. Unauthenticated 401; share key GET 200.
7. Query count: with 20 agents the endpoint issues no more than 10 SQL statements (count with a
   SQLAlchemy `before_cursor_execute` listener in the test).
8. `ruff check`, `ruff format --check`, `pytest`, frontend `lint`, `typecheck`, `test`, `build` all green.
9. Commit: `feat: Fleet backend (34g1)`.
