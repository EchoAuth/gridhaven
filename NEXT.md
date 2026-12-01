# Alert extras: bulk switch, rules, master switch, YAML export (32c2b)

Goal: backend only. Bulk-toggle per-check alerting, optional alert rules that widen who alerts and
where, a master switch persisted in the `settings` table, and a YAML export. No UI (that is 32d).

## Files
- `backend/gridhaven/models/alert.py`: add `AlertRuleScope` StrEnum (`everything`, `zone`, `tag`,
  `service`) and `AlertRule` (`alert_rules`: id, name String(80) unique, enabled bool default true,
  scope, `zone_id` FK zones SET NULL nullable, `tag` String(60) nullable, `check_id` FK checks
  CASCADE nullable, `target_ids` JSON list[int] nullable = all enabled targets, TimestampMixin).
  Use the existing `_enum` helper. Export from `models/__init__.py`.
- `backend/gridhaven/migrations/versions/0015_alert_rules.py` (down_revision = 0014 revision id).
  Lines <= 100 chars (ruff).
- `backend/gridhaven/alerts/rules.py` (new): `node_tags(node) -> set[str]` (reads
  `node.meta_json.get("tags")`, list of strings, lowercased, ignore non-strings),
  `matching_rules(session, check) -> list[AlertRule]`, `master_enabled(session, settings) -> bool`
  (settings row key `alerts.master_enabled` bool wins, else `settings.alerts_enabled`).
- `backend/gridhaven/alerts/engine.py`: a check is alert-active if `check.alert_enabled` OR any
  enabled rule matches. Targets: `check.alert_target_ids` if not None; else union of matching rules'
  `target_ids` (a rule with null means all enabled targets); else all enabled targets (current
  behaviour). Threshold/cooldown/quiet hours still come from the check.
- `backend/gridhaven/alerts/dispatch.py`: replace the `settings.alerts_enabled` gate with
  `master_enabled(session, settings)`. `api/alerts.py` summary `master_enabled` uses it too.
- `backend/gridhaven/schemas/alert.py`: `AlertRuleCreate/Update/Read`, `AlertBulkSwitch`,
  `AlertBulkResult`, `AlertMaster`.
- `backend/gridhaven/api/alerts.py` (or new `api/alert_rules.py` registered in `main.py`, tag
  `alerts`): endpoints below.
- `frontend/src/api/types.ts`, `frontend/src/api/client.ts`, `client.test.ts`: typed methods
  `api.alerts.rules.{list,create,update,remove}`, `api.alerts.bulk(body)`,
  `api.alerts.master.{get,set}`, `api.alerts.exportYaml()` (returns text).
- `backend/tests/test_api_alert_rules.py` (new), extend `tests/test_alerts_engine.py`.

## API
- `POST /api/checks/alert-switch` body `{enabled: bool, check_ids?: int[], zone_id?: int,
  tag?: str, canvas_id?: int}`. Exactly one of check_ids / zone_id / tag required (else 422);
  `canvas_id` optionally narrows zone/tag. zone selects checks on nodes with that `zone_id`; tag
  matches node tags case-insensitively. Unknown check ids or zone -> 422. Returns
  `{updated: int, check_ids: int[]}`. Only touches `alert_enabled`.
- `GET/POST /api/alert-rules`, `PATCH/DELETE /api/alert-rules/{id}`. Validation (422): scope
  `zone` needs existing `zone_id`; `tag` needs non-empty `tag` (stored lowercased); `service` needs
  existing `check_id`; `everything` must have none of them; unknown `target_ids` -> 422; duplicate
  name -> 409. Missing id -> 404.
- `GET /api/alerts/master` -> `{enabled: bool, source: "setting"|"env"}`;
  `PUT /api/alerts/master` body `{enabled: bool}` writes the settings row, returns same shape.
- `GET /api/alerts/export.yaml` -> `text/yaml` with `targets:` (name, kind, enabled, config; never
  `secret`, never any secret-derived field), `rules:` (name, enabled, scope, zone name, tag, check
  label, target names), `checks:` (only checks with alert_enabled: label, threshold, recovery,
  cooldown_s, quiet_start/end, target names), `master_enabled`. Use `yaml.safe_dump(sort_keys=False)`.

## Acceptance criteria
1. Bulk switch by ids, zone and tag each flips only the matching checks; other checks unchanged;
   none/two selectors -> 422.
2. Rule CRUD with every validation error above covered by tests.
3. Engine: check with `alert_enabled=false` but a matching enabled `everything`/zone/tag/service
   rule opens an alert after threshold; disabled rule does not; targets follow the order above
   (test asserts queued `alert_messages.target_id`s).
4. Master switch: PUT false stops dispatch (messages stay pending) even if env default true;
   GET reports `source`; with no row, `source=env`.
5. Export YAML parses with `yaml.safe_load`; a target created with a secret: the secret value and
   the key `secret` appear nowhere in the output (assert on the raw text).
6. Existing tests still pass; `ruff check`, `ruff format --check`, `pytest`, frontend lint,
   typecheck, vitest and build green. Client test covers each new method's URL and HTTP verb.
