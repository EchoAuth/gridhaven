# Agent extras ingest backend (34d2)

## Goal
The server stores the optional report fields the agent began sending in 34d1 (`containers`, `units`, `updates`, `certs`).
Containers, units and certs become health items with `source="agent"`. Updates become `pending_updates` rows with `source="agent"`.
They then appear on the existing Health and Updates pages. This milestone is mainly backend work, plus small frontend label and type changes.

## Files
- `backend/gridhaven/api/agent.py`: `ReportIn` gains the four optional fields (models below). Raise `MAX_BODY` to `256 * 1024`.
- `backend/gridhaven/agents_extras.py` (new): `ingest_extras(session, agent, node_id, body_extras, now) -> None`. This holds all mapping and pruning.
- `backend/gridhaven/agents.py`: `record_report` pops the four keys from `data` before building `last_report_json`, so the stored JSON stays small. It calls `ingest_extras` after the metric and heartbeat are written, inside the same commit.
- `backend/gridhaven/models/health.py`: add `HealthKind.unit = "unit"`. The enum is non-native with no constraint and length 16, so no migration is needed. Confirm this by running `alembic check` (or the existing migration test).
- `backend/gridhaven/schemas/health.py`: add `UnitData{active: str (max 32), sub: str (max 32)}` and register it in `DATA_SCHEMAS`. `ContainerData` gains `state: str | None = None` and `image: str | None = None`. `CertData.expires_at` becomes `datetime | None = None` and gains `error: str | None` (max 200). A model validator requires `expires_at` or `error`.
- `backend/gridhaven/health.py`: add a `_unit` rule and register it. Extend `_container` and `_cert` (rules below).
- `frontend/src/api/types.ts`: add `"unit"` to `HealthKind`.
- `frontend/src/pages/HealthItemForm.tsx`: add `KIND_LABEL.unit = "Systemd unit"`. Unit FIELDS are `active` (select: active, inactive, failed, activating) and `sub` (text). The default is `{active:"active", sub:"running"}`.
- `frontend/src/pages/Health.tsx`: in `keyValue`, add the `unit` case `"<active> (<sub>)"`. For a cert with `error`, show the error.
- `frontend/src/ops/opsFormat.ts`: `sourceLabel("agent")` returns `"Agent"`.
- Tests: `backend/tests/test_agent_extras.py` (new). Update the 413 test in `backend/tests/test_agents.py` to send more than 256 KiB. Extend `frontend/src/pages/Health.test.tsx`.
- `docs/api.md`: add the report fields to the agent section.

## Report models (pydantic, `extra="ignore"`, all optional, default None = "collector off, leave rows alone")
```py
ContainerIn{name<=128, image<=255, state<=32, health: Literal["healthy","unhealthy","starting","none"], status<=255}  # list max 200
UnitIn{name<=128, active<=32, sub<=32}                                   # list max 100
UpdateItemIn{package<=255, current_version<=128, new_version<=128, security: bool}
UpdatesIn{manager: Literal["apt","dnf","none"], checked_at: datetime, items: list[UpdateItemIn] max 500}
CertIn{host<=253, port 1..65535, expires_at: datetime|None, days_left: int|None, issuer<=255, subject<=255, error<=200|None}  # max 50
```

## Mapping rules (`ingest_extras`)
- Each item is keyed by `(node_id, kind, name, source="agent")`, with `observed_at=now`, and is refreshed through the same `evaluate` path as `/health/observations`.
  - Container: `name` is the container name. `data={health,status,state,image}`.
  - Unit: `name` is the unit name. `data={active,sub}`.
  - Cert: `name=f"{host}:{port}"`. `data={expires_at,issuer,subject,error}`.
- Pruning runs per list. When a list key is present, delete agent-sourced rows of that kind on this node that are missing from it. An empty list deletes all of them. An absent key touches nothing.
- Agent-sourced rows never touch `manual` or `check` rows with the same name.
- Updates (when present) upsert `pending_updates` by `(package, manager)` with `source="agent"` and `observed_at=checked_at`, then prune missing rows.
  - `manager=="none"` deletes all agent rows for the node.
  - If the newest agent row's `observed_at` already equals `checked_at`, skip the upsert entirely (the agent caches results for 6 h).
- Rules:
  - `_unit`: `failed` -> degraded "failed". `active` -> ok "active (<sub>)". `activating`/`reloading`/`deactivating` -> warn. Anything else -> warn "<active> (<sub>)".
  - `_container`: `state=="dead"` -> degraded. `state` set and not `running` -> warn "<state>". After that, the existing health logic applies.
  - `_cert`: `expires_at is None` -> degraded "check failed: <error>".
- If the agent has no `node_id`, skip extras silently. Nothing in the extras path may raise a 500: log it and continue.

## Acceptance criteria (pytest unless noted)
1. A report with all four fields creates container, unit and cert health items with `source="agent"` plus pending_updates rows. `GET /api/health-items?node_id=` and the Updates list endpoint return them.
2. A second report without one container and with `units: []` removes that container and every agent unit. A report that omits `certs` keeps the existing cert items.
3. A manual container item with the same name as an agent container survives every agent report unchanged.
4. States:
   - `failed` unit -> degraded.
   - Exited container -> warn. Dead container -> degraded. Unhealthy container -> degraded.
   - Cert with `error` and null expiry -> degraded, and the detail contains the error.
   - Cert 3 days out -> degraded. Cert 20 days out -> warn.
5. Updates:
   - Same `checked_at` twice -> the row count and `updated_at` stay unchanged.
   - A new `checked_at` with fewer items prunes the missing rows.
   - `manager:"none"` -> zero agent rows.
   - Security flag round-trips into the per-node update summary.
6. `agent.last_report_json` contains none of the four keys. Oversize lists (201 containers) -> 422. A 300 KiB body -> 413. A body of about 100 KiB with 500 updates is accepted.
7. Existing reports without extras behave exactly as before. The full backend `ruff check`, `ruff format --check` and `pytest` all pass.
8. Frontend: `npm run lint && npm run typecheck && npm test && npm run build` pass. A Health test renders a `unit` item with the label "Systemd unit" and the "active (running)" key value, and a cert error item. The manual form offers the Systemd unit kind.

## UI notes
- There is no new screen. The existing Health/Updates empty, loading and error states stay unchanged.
- Source chips read "Agent".
- Taste rules: state is never shown by colour alone, so keep the existing badge shape and label. Use tabular numerals for counts.
