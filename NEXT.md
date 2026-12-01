# Alert core backend: per-service switch, engine, folding, outbox

Milestone 32c1. Goal: alerts are opt-in **per check** (BRIEF "Alerts are per service"). A check whose
`alert_enabled` is false never creates alerts or messages. Backend only, plus typed client methods. No UI.

## Data model (migration `backend/gridhaven/migrations/versions/0014_alerts.py`, revises 0013)
- `models/check.py` `Check` new columns: `alert_enabled` bool default False; `alert_threshold` int default 3
  (consecutive down results); `alert_recovery` bool default True; `alert_cooldown_s` int default 900;
  `alert_quiet_start`/`alert_quiet_end` String(5) "HH:MM" nullable; `alert_target_ids` JSON nullable
  (null = all enabled targets); `fail_count` int default 0 (consecutive downs, reset on up).
- New `models/alert.py` (export in `models/__init__.py`):
  - `AlertTarget(TimestampMixin)` `alert_targets`: `id, name` String(80) unique, `kind` StrEnum `log|webhook`,
    `enabled` bool default True, `config` JSON (non-secret), `secret` Text nullable (Fernet via `crypto.encrypt`).
  - `Alert(TimestampMixin)` `alerts`: `id, check_id` FK CASCADE indexed, `node_id` FK CASCADE, `state`
    `open|resolved`, `opened_at, resolved_at` (tz), `root_alert_id` FK alerts SET NULL, `alert_count` int default 1.
  - `AlertMessage` `alert_messages`: `id, alert_id` FK CASCADE nullable (null for tests), `target_id` FK CASCADE,
    `kind` `down|recovery|test`, `status` `pending|sent|failed|cancelled`, `attempts` int, `next_attempt_at`,
    `last_error` String(500) default "", `sent_at` nullable, `created_at`. Index `(status, next_attempt_at)`.
- `config.py`: `alerts_enabled: bool = True` (master kill switch for the sender only), `alert_fold_grace_s:
  int = 30`, `alert_max_attempts: int = 6`, `timezone: str = "UTC"` (quiet hours). Add to `.env.example`.

## Engine (`backend/gridhaven/alerts/engine.py`, pure DB logic, no network)
- `on_result(session, check, state, now)` called from `checks/scheduler._record` after commit; wrap in
  try/except + log like `upsert_cert`. Updates `fail_count` for every check; returns early if `alert_enabled` false.
- Open: `fail_count == alert_threshold` and no open alert for the check. If the check's last resolved alert
  resolved < `alert_cooldown_s` ago, reopen it (`state=open`, `alert_count += 1`, no new down message).
  Otherwise create alert and one `down` message per target (`alert_target_ids` or all enabled), status pending,
  `next_attempt_at = now + alert_fold_grace_s`.
- Folding: walk `node.parent_id` chain (max depth 8, stop on cycles). If an ancestor node has an open alert,
  set `root_alert_id` to that alert's root and do not create messages. After opening a root, re-parent any
  open root alerts on descendant nodes under it and set their pending messages to `cancelled`.
  Only alert-enabled checks have alerts, so children without the switch stay silent by construction.
- Resolve: on `up` with an open alert, set resolved; if `alert_recovery` and its down message was not
  cancelled, queue `recovery` messages (no grace). Folded children resolve silently.
- Quiet hours (in `settings.timezone`, window may wrap midnight): messages created inside the window get
  `next_attempt_at` = window end. Messages are held, never dropped.

## Dispatcher (`alerts/dispatch.py`, `alerts/senders.py`)
- `async dispatch_due(session_factory, now, settings) -> int`: no-op if `alerts_enabled` false. Sends pending
  messages with `next_attempt_at <= now`; text built at send time: "DOWN: <node> <kind> <target>" plus
  "+ n dependent services: a, b" for folded children; recovery includes duration.
- Failure: `attempts += 1`, `next_attempt_at = now + 30s * 2**(attempts-1)`, `last_error`; status `failed`
  at `alert_max_attempts`. Run from `scheduler_loop` each tick (separate task like snmp, one pass at a time).
- Senders: `log` writes to logger `gridhaven.alerts`; `webhook` POSTs JSON `{event, text, alert_id, check_id,
  node, state, at}` with httpx (timeout 10s); `secret` holds `{"url": ...}`. Registry dict kind -> sender so 32c2 adds more.

## API (`api/alerts.py`, `schemas/alert.py`, tag `alerts`, session auth like other routes)
- Check schemas: `CheckCreate/Update/Read` gain the alert fields (threshold 1..20, cooldown 0..86400, quiet
  both-or-neither, "HH:MM" validated, target ids must exist -> 422). `ServiceRow` gains `alert_enabled`.
- `GET /api/alert-targets` -> `[{id,name,kind,enabled,config,secret_set,created_at}]` (never the secret or URL).
  `POST` `{name,kind,enabled?,config?,secret?: {url}}` 201; webhook requires http(s) url -> 422 otherwise.
  `PATCH /{id}` (omitted secret = keep); `DELETE /{id}` 204; `POST /{id}/test` -> `{status:"sent"|"failed",
  detail}` sends immediately, records a `test` message.
- `GET /api/alerts?state=open|resolved|all&limit=100` -> `[{id,check_id,node_id,node_label,check_label,state,
  opened_at,resolved_at,duration_s,root_alert_id,folded_count,alert_count,message_status}]` roots first.
  `GET /api/alerts/{id}` adds `children` and `messages` `[{id,target_name,kind,status,attempts,last_error,sent_at}]`.
- `GET /api/alerts/summary` -> `{services_with_alerts, services_total, open, targets_enabled, master_enabled}`.
- Frontend: types + methods in `frontend/src/api/types.ts` / `client.ts` with a client test.

## Acceptance (`backend/tests/test_alerts_engine.py`, `test_api_alerts.py`; mock httpx with MockTransport)
1. Check with switch off failing 10 times: zero alerts, zero messages.
2. Switch on, threshold 3: 2 downs no alert, 3rd opens one alert with one pending down message per target.
3. Gateway (parent) and child both alert-enabled and down: one root, child folded, one message total;
   message text lists the child. Child failing first then parent: child's pending message becomes cancelled.
4. Recovery queues recovery message; `alert_recovery=false` queues none; reopen within cooldown increments
   `alert_count` with no new message.
5. Quiet hours 22:00-07:00, failure at 23:00 UTC -> `next_attempt_at` 07:00 next day.
6. Webhook 500 -> retried with backoff, `failed` after max attempts; `alerts_enabled=false` sends nothing.
7. Target API never returns secret/URL (assert response JSON lacks the URL string); DB stores ciphertext.
8. `ruff check`, `ruff format --check`, `pytest`, frontend lint/typecheck/test/build all green.
