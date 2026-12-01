# SNMP polling backend (31d5)

Goal: optional read-only SNMP v2c/v3 polling per device, credentials encrypted at rest, walked MIBs
turned into port observations with source `snmp` (plus `lldp`/`mac` rows). Backend + typed client only;
the UI is 31d6. All SNMP I/O goes behind one small client interface so tests never touch the network.

## Files
- `backend/pyproject.toml`: add `cryptography` and `pysnmp>=7` to dependencies (pysnmp imported lazily
  inside `snmp/client.py` only).
- `backend/gridhaven/crypto.py` (new): `encrypt(text) -> str`, `decrypt(token) -> str` using Fernet,
  key = urlsafe-b64 of HKDF-SHA256(`settings.secret_key`, info=b"gridhaven-snmp", 32 bytes).
  `decrypt` raises `CredentialError` on a bad token (e.g. secret changed).
- `backend/gridhaven/models/snmp.py` (new): `SnmpConfig` (one per node, `node_id` FK unique, cascade
  delete): `enabled` bool, `version` "2c"|"3", `host` str (blank = node.ip), `port` int=161,
  `interval_s` int=300, `timeout_s` float=2.0, `v3_user`, `v3_auth_proto` (none|sha|sha256),
  `v3_priv_proto` (none|aes|aes256), `secret_enc` Text (encrypted JSON: community or auth/priv keys),
  `last_poll_at`, `last_ok_at`, `last_error` str(255) default "". Register in `models/__init__.py`.
- `backend/gridhaven/migrations/versions/0012_snmp.py`: create `snmp_configs`; downgrade drops it.
- `backend/gridhaven/snmp/client.py`: `class SnmpClient(Protocol): async def walk(oid: str) ->
  list[tuple[str, object]]`; `make_client(cfg, secrets) -> SnmpClient` (pysnmp, GET-NEXT/BULK only,
  never SET); module-level `client_factory = make_client` so tests monkeypatch it.
- `backend/gridhaven/snmp/mibs.py`: pure `collect(client) -> CollectResult` mapping walks to per-ifIndex
  data: IF-MIB ifName/ifDescr/ifOperStatus/ifAdminStatus/ifHighSpeed (fallback ifSpeed/1e6), ifAlias;
  BRIDGE-MIB dot1dBasePortIfIndex + dot1dTpFdbPort -> MACs per port (also Q-BRIDGE dot1qTpFdbPort);
  LLDP-MIB lldpRemChassisId/lldpRemPortId/lldpRemSysName/lldpRemManAddr per local port;
  POWER-ETHERNET-MIB pethPsePortDetectionStatus + vendor-free power (watts if present, else None).
  Admin down -> `disabled`, oper up/down -> `up`/`down`, else `unknown`. A walk that errors or is
  empty is skipped, not fatal.
- `backend/gridhaven/snmp/poller.py`: `async poll_node(session, node) -> PollResult` builds items and
  applies them through the shared ingest function with `replace=True` for source `snmp`, `lldp`
  (if any LLDP rows) and `mac` (if any FDB rows). Port matching: ifName then ifDescr against model port
  keys/labels (same rule as ingest). Updates `last_poll_at`, `last_ok_at`/`last_error`.
  `async poll_due(session_factory, now)` polls enabled configs whose `last_poll_at` + interval <= now,
  max 4 concurrent.
- `backend/gridhaven/api/ports.py`: extract the body of `ingest_observations` into
  `apply_observations(session, node, model, source, items, replace, observed_at) -> IngestResult`
  (no behaviour change; route calls it). Allow `PortSource.snmp` internally only; the HTTP route
  still rejects `snmp` with 422.
- `backend/gridhaven/api/snmp.py` (new, protected router, register in `main.py`):
  `GET/PUT/DELETE /api/nodes/{id}/snmp`, `POST /api/nodes/{id}/snmp/test`, `POST .../snmp/poll`.
- `backend/gridhaven/checks/scheduler.py`: call `poll_due` each loop when `settings.snmp_enabled`.
- `config.py` + `.env.example` + `docs/configuration.md`: `GRIDHAVEN_SNMP_ENABLED=true`.
- `docs/api.md`: SNMP section. `frontend/src/api/types.ts` + `client.ts`: `SnmpConfig`, `SnmpConfigIn`,
  `SnmpTestResult`, `PollResult`; `api.getSnmp`, `putSnmp`, `deleteSnmp`, `testSnmp`, `pollSnmp`.
- Tests: `tests/test_crypto.py`, `tests/test_snmp_mibs.py`, `tests/test_api_snmp.py`, migration test,
  vitest case in `client.test.ts`. Use a `FakeClient` returning canned OID tables.

## API shapes
```
SnmpConfigIn { enabled: bool=true, version: "2c"|"3", host: str<=255 = "", port: 1..65535 = 161,
  interval_s: 60..86400 = 300, timeout_s: 0.5..30 = 2, community?: str<=64,
  v3_user?: str<=64, v3_auth_proto: none|sha|sha256 = sha, v3_auth_key?: str 8..64,
  v3_priv_proto: none|aes|aes256 = aes, v3_priv_key?: str 8..64 }
SnmpConfig (response) { node_id, enabled, version, host, port, interval_s, timeout_s, v3_user,
  v3_auth_proto, v3_priv_proto, has_secret: bool, last_poll_at, last_ok_at, last_error }
SnmpTestResult { ok: bool, sys_name: str, sys_descr: str, interfaces: int, error: str }
PollResult { ok: bool, error: str, ports_matched: int, ports_unmatched: list[str],
             snmp: IngestResult|null, lldp: IngestResult|null, mac: IngestResult|null }
```
- PUT: secret fields omitted keep the stored secret; v2c needs a community on first save, v3 needs
  user + auth key (+ priv key if priv != none) -> else 422. Secrets are NEVER in any response, log
  line or error string. GET with no config -> 404. Node without model: PUT allowed, poll -> 409.
- test: GET sysName/sysDescr + count ifIndex; never writes observations.

## Acceptance criteria
1. PUT then GET returns `has_secret: true` and no community/key fields; the DB column does not
   contain the plaintext community; `decrypt` round-trips.
2. PUT without secret fields after a first save keeps the old secret (poll still authenticates).
3. Poll with FakeClient: ifOperStatus up + ifHighSpeed 1000 on `Gi1/0/1` -> GET ports shows an
   `snmp` source with state up, speed 1000; LLDP row resolves the peer by sysName (source `lldp`).
4. FDB MAC equal to another node's MAC -> `mac` observation connected to that node.
5. Second poll with a port gone removes that port's `snmp` row; manual/cable rows untouched.
6. FakeClient raising timeout -> `ok:false`, `last_error` set, error contains no secret.
7. `poll_due` polls only enabled, due configs; disabled or not-yet-due are skipped.
8. POST `/ports/observations` with source `snmp` still 422; existing observation tests pass.
9. Share key / anonymous -> 401/403 on all SNMP routes. Deleting the node deletes its config.
10. Migration up/down passes; ruff, pytest, eslint, tsc, vitest, build all green.
