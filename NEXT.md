# Downsampled agent metrics retention (34f2)

## Goal
Keep agent metric history cheap: roll raw `agent_metrics` rows into 5 min and 1 h buckets
(avg and max), keep raw rows only for a short window, and let the node agent history endpoint
read rollups for longer ranges. Backend only, no UI change (frontend type gains `range` param only).

## Files
- `backend/gridhaven/models/agent.py`: add `AgentMetricRollup` (`__tablename__ = "agent_metric_rollups"`):
  `id`, `agent_id` FK agents.id ondelete CASCADE, `bucket_s` int (300 or 3600), `at` DateTime(tz) bucket
  start (floored to UTC epoch multiple of bucket_s), `samples` int, `cpu_avg`, `cpu_max`, `mem_avg`,
  `mem_max`, `load1_avg`, `load1_max`, `net_rx_avg`, `net_rx_max`, `net_tx_avg`, `net_tx_max` (Float, nullable).
  Unique constraint `uq_agent_rollup` on (`agent_id`, `bucket_s`, `at`). Export it from `models/__init__.py`.
- `backend/gridhaven/migrations/versions/0026_agent_metric_rollups.py`: revision "0026", down "0025",
  create table + unique constraint; downgrade drops it. Lines <= 100 chars (ruff E501).
- `backend/gridhaven/agent_rollups.py` (new):
  - `floor_bucket(at: datetime, bucket_s: int) -> datetime` (UTC-aware).
  - `rollup(session, now, raw_hours: int) -> dict[int, int]`: for each bucket size, aggregate raw rows of
    *complete* buckets (bucket end <= now) newer than the latest existing rollup per agent/bucket_s,
    upsert (recompute if row exists, so re-runs are idempotent). Use SQL GROUP BY over an integer bucket
    expression, not Python loops over every row. Returns `{300: n_rows_written, 3600: n}`.
  - `purge(session, now, raw_hours, five_min_days, metrics_days) -> None`: delete raw rows older than
    `raw_hours`, but never the newest raw row per agent (drawer "latest" card) and never rows whose 5 min
    bucket is not yet rolled up; delete 300 s rollups older than `five_min_days`; delete 3600 s rollups
    older than `metrics_days`. Commits.
- `backend/gridhaven/agents.py`: `purge_metrics` delegates to `agent_rollups.purge` (keep signature
  usable or update its single caller).
- `backend/gridhaven/checks/scheduler.py`: in the loop, run `agent_rollups.rollup` every
  `ROLLUP_EVERY_S = 300` (own `last_rollup` timestamp), before the hourly purge.
- `backend/gridhaven/config.py`: `agent_metrics_raw_hours: int = 48`, `agent_metrics_5m_days: int = 7`.
  `agent_metrics_days` (30) now means how long hourly rollups live.
- `backend/gridhaven/api/agents.py` `node_agent`: new query `range: Literal["1h","24h","7d","30d"] = "24h"`.
  1h and 24h: raw rows (current strided behaviour, max 288 points); if raw rows are missing for part of the
  window, fill the gap from 300 s rollups. 7d: 300 s rollups for the last `five_min_days`, 3600 s beyond,
  strided to <= 336 points. 30d: 3600 s rollups, <= 720 points. Points use avg values; add optional
  `cpu_max`, `mem_max` to `AgentPoint` (None for raw points). Oldest first, no duplicate timestamps.
  422 for an unknown range (FastAPI does this via Literal).
- `backend/gridhaven/schemas/agents.py`: `AgentPoint` gains `cpu_max: float | None = None`, `mem_max`.
- `frontend/src/api/types.ts` + client: `AgentPoint` optional `cpu_max`, `mem_max`; node agent client
  method accepts optional `range` (default unchanged). No visual change.
- `.env.example`, `docs/configuration.md`, `docs/agent.md`: document the two new settings and the
  retention tiers. `docs/api.md` line for `GET /api/nodes/{node_id}/agent`: describe `range`.
- `backend/tests/test_agent_rollups.py` (new).

## Acceptance criteria (pytest)
1. Migration upgrade/downgrade round-trips on a temp SQLite DB; existing migration tests pass.
2. 12 raw samples spread over one 5 min bucket with cpu 10..65 give one 300 s rollup with
   `samples=12`, correct avg and max; the incomplete current bucket is not rolled up.
3. Running `rollup` twice writes no duplicate rows (unique constraint holds) and values are unchanged.
4. Hourly rollups match the raw data of the hour (avg of samples, not avg of 5 min avgs).
5. `purge` with raw_hours=48 deletes raw rows older than 48 h only after they are rolled up, keeps the
   newest raw row per agent, drops 300 s rollups past 7 days and 3600 s past `agent_metrics_days`.
6. `GET /api/nodes/{id}/agent` without `range` returns the same shape as before (existing tests green);
   `?range=7d` over seeded 10 days of rollups returns <= 336 points, oldest first, with `cpu_max` set;
   `?range=30d` uses hourly rollups only; `?range=bogus` gives 422.
7. Deleting an agent cascades its rollups.
8. `make lint` and `make test` (ruff, ruff format --check, pytest, eslint, tsc, vitest) pass.

Commit: `feat: Downsampled agent metrics retention (34f2)`.
