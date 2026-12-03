# Enrolment keys and agent management backend (34b1)

Goal: let many hosts enrol with one reusable enrolment key, each receiving its own `gha_` agent token;
detect cloned VM images; give admins rename and rotate. Backend only, no UI (that is 34b2).
Builds on 34a: `backend/gridhaven/models/agent.py`, `api/agent.py`, `api/agent_tokens.py`, `agents.py`.

## Files
- `backend/gridhaven/models/agent.py`:
  - New `EnrolmentKey(TimestampMixin)`, table `enrolment_keys`: id, name(80), key_hash(64, unique),
    prefix(8), canvas_id FK canvases (SET NULL) nullable, tags JSON list, expires_at nullable,
    max_uses int nullable, uses int default 0, revoked bool, last_used_at nullable.
  - `AgentToken`: add `enrolment_key_id` FK enrolment_keys (SET NULL) nullable.
  - `Agent`: add `machine_id` String(64) default "" (sha256 hex sent by the agent).
  Export `EnrolmentKey` from `models/__init__.py`.
- `backend/gridhaven/migrations/versions/0024_enrolment_keys.py` (revises 0023): table + 2 columns
  (use `batch_alter_table` for SQLite). Add to `tests/test_migrations.py` expectations.
- `backend/gridhaven/api/enrolment_keys.py` (new, on `protected`, tag `agents`):
  - `GET /api/enrolment-keys` -> active (not revoked) keys: id, name, prefix, canvas_id, tags,
    expires_at, max_uses, uses, created_at, last_used_at, `usable` (bool: not expired, uses < max).
  - `POST /api/enrolment-keys` {name 1..80, canvas_id?, tags?: string[] (<=20), expires_at?,
    max_uses? (1..10000)} -> 201 row + `key` (prefix `ghk_`, via `auth.new_secret`), shown once.
    Unknown canvas -> 422; expires_at in the past -> 422.
  - `DELETE /api/enrolment-keys/{id}` -> 204 revoke (tokens already issued keep working).
- `backend/gridhaven/api/agent.py`:
  - `EnrollIn` gains optional `machine_id` (`^[a-f0-9]{64}$`) and `tags?: string[]` (<=20).
    Existing `/api/agent/enroll` stores machine_id when given.
  - New `POST /api/agent/enroll-key`, auth `Authorization: Bearer ghk_...` (401 if missing, unknown,
    revoked; 403 `"Enrolment key expired"` or `"Enrolment key used up"`). Rate limited with the
    same `_take_slot` keyed `("key", id)` (change the dict key type to a tuple; keep tokens as
    `("token", id)`). Body = EnrollIn with machine_id required. Logic:
    a. Agent with same agent_uid exists and same machine_id -> re-install: revoke its old token,
       issue a new one, point `agent.token_id` at it, keep node. Does NOT count a use.
    b. Same agent_uid, different machine_id -> clone: create a new Agent with a server-generated
       uid (`secrets.token_hex(16)`), new token, new node. Counts a use.
    c. Unknown uid -> new Agent + token + node. Counts a use.
    New tokens: name = agent name, canvas_id and enrolment_key_id from the key, tags = key tags
    plus body tags (deduped, order kept). Response 201
    `{agent_id, node_id, agent_uid, token, interval_s, server_time, cloned: bool}`; the agent must
    adopt the returned `agent_uid` and `token`.
  - Unique names: helper `agents.unique_name(session, name, exclude_id=None)` returns name, else
    `name-2`, `name-3`... across all agents. Used by both enroll routes for new agents.
- `backend/gridhaven/api/agent_tokens.py`:
  - `POST /api/agent-tokens/{id}/rotate` -> 200 `AgentTokenCreated`: new secret on a new row with
    same name/canvas/tags, agent re-pointed, old row revoked. Revoked/unknown -> 404.
  - `AgentTokenOut` gains `enrolment_key_id`; `AgentSummary` gains `machine_id` (first 12 chars only).
- `backend/gridhaven/api/agents.py` (new, on `protected`): `PATCH /api/agents/{id}` {name 1..120}
  -> renames agent and its node label; duplicate -> 409 `"Name already used"`. Returns AgentSummary.
- `backend/gridhaven/main.py`: include the two new routers.
- `docs/api.md` section "Agents": document every new route; `backend/tests/test_enrolment_keys.py`.

## Acceptance (pytest)
1. Create key returns `ghk_` secret once; only hash stored; list never contains it; `usable` true.
2. Enrol 3 hosts with one key -> 3 distinct agents, 3 distinct `gha_` tokens, 3 nodes; each token
   can `/api/agent/report`; revoking one token leaves the other two working.
3. Key with max_uses=2: third new host -> 403 used up; expired key -> 403; revoked key -> 401;
   `ghk_` on `/api/agent/report` or `/api/canvases` -> 401; `gha_` on enroll-key -> 401.
4. Re-install (same uid + machine_id) keeps node_id, old token -> 401, new token works, uses unchanged.
5. Clone (same uid, other machine_id) -> new agent_uid, new node, `cloned: true`, original untouched.
6. Two hosts named "vps" -> nodes "vps" and "vps-2"; PATCH rename updates node label; rename to an
   existing name -> 409.
7. Rotate: old secret 401, new secret reports to the same agent/node.
8. Tags merged key + body on the token and node `meta_json.tags`.
9. `ruff check`, `ruff format --check`, `pytest`, frontend lint/typecheck/vitest/build all green.
