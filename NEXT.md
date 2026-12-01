# Observation ingest (31d4)

Goal: let agents/scripts push LLDP/CDP/MAC-table/ARP observations per port, resolve the neighbour to a
node on the same canvas, expire stale ones. Backend + typed client only; no new screens (UI is 31d6).

## Files
- `backend/gridhaven/models/port.py`: add to `NodePort`: `remote_chassis_id` String(64) default "",
  `remote_port_id` String(64) default "", `remote_name` String(255) default "", `remote_ip` String(64)
  default "", `remote_macs` JSON list default `[]`.
- `backend/gridhaven/migrations/versions/0011_port_observations.py`: add those columns (server defaults
  `''` / `'[]'`), downgrade drops them. Use batch_alter_table (SQLite).
- `backend/gridhaven/neighbours.py` (new): `normalize_mac(s) -> str` (accepts `aa:bb..`, `aa-bb..`,
  `aabb.ccdd.eeff`, upper/lower; returns lowercase colon form or "" if invalid);
  `resolve(session, node, item) -> tuple[int | None, str | None]` returning (peer node id, peer port key).
  Order: chassis_id (as MAC) == node.mac, any of macs == node.mac, ip == node.ip, name == hostname or
  label (case-insensitive; also compare the part before the first dot). Same canvas only, never self,
  first match wins. Peer port key: if peer has a model, match `remote_port_id` against the model's
  port keys (`group:number`) or labels (case-insensitive); else None.
- `backend/gridhaven/schemas/port.py`: add `ObservationIn`, `ObservationBatch`, `IngestResult`,
  `UnresolvedNeighbour`; add the five remote fields to `Observation` (response).
- `backend/gridhaven/api/ports.py`: `POST /api/nodes/{node_id}/ports/observations` (needs `UserDep`).
- `backend/gridhaven/api/canvases.py` (or a new router registered in main): `GET
  /api/canvases/{id}/neighbours/unresolved`.
- `backend/gridhaven/config.py` + `.env.example`: `GRIDHAVEN_OBSERVATION_TTL_HOURS=24`.
- `backend/gridhaven/checks/scheduler.py` `purge_old`: also delete `NodePort` rows with source in
  {lldp, cdp, mac, arp, snmp} and `observed_at < now - ttl`. Never touch manual rows.
- `frontend/src/api/types.ts` + `client.ts`: types and `api.ingestObservations(nodeId, batch)`,
  `api.unresolvedNeighbours(canvasId)`; extend `Observation` type with remote fields.
- Tests: `backend/tests/test_api_observations.py`, `backend/tests/test_neighbours.py`,
  migration test update, a vitest case in `client.test.ts`.

## API shapes
```
ObservationIn  { port: str  ("group:number" key OR a model port label, e.g. "Gi1/0/3"),
  state?: up|down|disabled|unknown = unknown, speed_mbps?: int>0, poe_watts?: 0..100,
  vlan_id?: 1..4094, description?: str<=120,
  chassis_id?: str<=64, port_id?: str<=64, name?: str<=255, ip?: str<=64, macs?: list[str] <=256 }
ObservationBatch { source: "lldp"|"cdp"|"mac"|"arp", replace: bool = false,
                   observed_at?: datetime (default now), items: list[ObservationIn] (1..1024) }
IngestResult { accepted: int, resolved: int, unresolved: int, removed: int,
               rejected: list[{ index: int, error: str }] }
UnresolvedNeighbour { node_id, node_label, port_key, source, chassis_id, port_id, name, ip, macs,
                      observed_at }
```
- Upsert by (node, group, number, source); store remote fields, `mac` = first normalized MAC,
  `connected_node_id`/`connected_port_key` from `resolve` (cleared when unresolved).
- Invalid MACs in `macs` are dropped silently; an item whose `port` is not in the model is rejected
  (listed in `rejected`, others still applied). `source` manual/cable/snmp -> 422.
- `replace=true`: delete this node's rows of that source whose port was not in the batch; count in
  `removed`.
- Node without model or model missing -> 409. Unknown node -> 404. Share-key/anon -> 401/403 as other
  write routes.
- Unresolved list: non-manual observations on the canvas with `connected_node_id IS NULL` and any of
  chassis_id/name/ip/macs non-empty, newest first.

## Acceptance criteria
1. Ingest LLDP item with `name` equal to another node's hostname -> GET ports shows `connected` to that
   node with source `lldp` in `sources`; `port_id` matching a peer port label sets `port_key`.
2. MAC `AABB.CCDD.EEFF` resolves to a node whose mac is `aa:bb:cc:dd:ee:ff`; node on another canvas
   never matches; self never matches.
3. Re-posting the same port/source updates one row (no duplicates).
4. Bad port in item 1 of 3 -> 200, `accepted=2`, `rejected=[{index:1,...}]`.
5. `replace=true` removes omitted ports of that source only; manual and other sources untouched.
6. `purge_old` deletes lldp rows older than TTL, keeps fresh ones and all manual rows.
7. Cable/manual still outrank lldp in the merged view (existing tests still pass).
8. Unresolved endpoint lists an unmatched lldp neighbour, not a resolved one.
9. Migration upgrade/downgrade passes; ruff, pytest, eslint, tsc, vitest, build all green.
