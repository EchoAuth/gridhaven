# 31c1 Port model backend

## Goal
Store per-port observations for a device (one row per source) and expose a merged per-port view built
from the node's catalog model. Manual source only is writable now; 31d adds LLDP/CDP/MAC/ARP/SNMP.
No UI in this milestone beyond typed client methods.

## Files
- `backend/gridhaven/models/port.py` (new): `PortSource` StrEnum `manual, lldp, cdp, snmp, mac, arp`;
  `PortState` StrEnum `up, down, disabled, unknown`; `NodePort(TimestampMixin, Base)`, table `node_ports`:
  `id`, `node_id` FK nodes CASCADE, `group_id` str(32), `number` int, `source` (PortSource, default manual),
  `state` (default unknown), `speed_mbps` int|None, `poe_watts` float|None, `vlan_id` int|None,
  `tagged_vlans` JSON list[int] default [], `description` str(120) default "", `connected_node_id` FK nodes
  SET NULL, `connected_port_key` str(48)|None (format `group:number`), `mac` str(32) default "",
  `observed_at` datetime. UniqueConstraint(node_id, group_id, number, source). Export in `models/__init__.py`.
- `backend/gridhaven/migrations/versions/0008_node_ports.py` (new, revises 0007; lines <= 100 chars).
- `backend/gridhaven/schemas/port.py` (new) + re-export in `schemas/__init__.py`.
- `backend/gridhaven/ports.py` (new): pure `merge_ports(model, rows, labels) -> list[PortRow]`.
- `backend/gridhaven/api/ports.py` (new, tag `ports`), included in `main.py` under `protected`; add
  `ports` to `OPENAPI_TAGS`.
- `backend/gridhaven/seed.py`: manual cabling on `core-sw` (see below).
- `backend/tests/test_ports_merge.py`, `backend/tests/test_api_ports.py` (new); extend `test_migrations.py`.
- `frontend/src/api/types.ts`, `frontend/src/api/client.ts` (+ `client.test.ts`): `listPorts`, `putPort`,
  `deletePort`.
- `docs/api.md`: Ports section.

## API
`GET /api/nodes/{id}/ports` -> 200 `{node_id, model_slug: str|null, ports: PortRow[]}`; 404 unknown node.
Node without `model_slug`, or slug no longer in the catalog -> `ports: []` (still 200).
PortRow: `{key: "lan:3", group, number, label, type, poe_capable, state, speed_mbps, poe_watts, vlan_id,
tagged_vlans, description, connected: {node_id, label, port_key|null}|null,
panel_state: "known"|"unidentified"|"nolink", sources: Observation[]}`.
Observation: `{source, state, speed_mbps, poe_watts, vlan_id, connected_node_id, connected_port_key, mac,
observed_at}`, ordered by priority `manual > lldp > cdp > snmp > mac > arp`.
Merge: each field takes the first non-null value in priority order (state: first not `unknown`).
`panel_state`: `known` if `connected` set; else `unidentified` if state `up` or any `mac` present; else `nolink`.
Ports come from `expand_ports(model)` in catalog order; rows for ports not in the model are ignored.

`PUT /api/nodes/{id}/ports/{group}/{number}` body (all optional): `state, speed_mbps (>0), poe_watts (0-100),
vlan_id (1-4094), tagged_vlans (each 1-4094, unique), description, connected_node_id, connected_port_key`.
Upserts the `manual` row, sets `observed_at=now`, returns the merged PortRow. Errors: 404 node or port not
in model; 409 node has no model; 422 when `poe_watts` set on a non-PoE port, connected node is itself or on
another canvas, `connected_port_key` given without node or not a port of that node's model.
`DELETE /api/nodes/{id}/ports/{group}/{number}` removes the manual row -> 204 (404 if none).
Deleting a node cascades its rows; a deleted connected node nulls `connected_node_id`.

## Seed
`core-sw`: `sfp-plus:25` connected to `edge-gw` (state up, 10000), `lan:1` to `pve-01`, `lan:2` to
`nas-01`, `lan:3` to `ap-hall` (vlan 1, tagged [20, 30]), `lan:5` state up with mac only (unidentified).

## Acceptance
- `cd backend && ruff check . && ruff format --check . && pytest -q` green; migrations up/down 0008 tested.
- Merge unit tests: priority order, per-field fallback, panel_state all three cases, unknown-port rows dropped.
- API tests cover every status code listed above, cascade on node delete, SET NULL on connected node delete.
- Seeded demo: `GET` on core-sw returns 27 ports, `lan:1` known with `connected.label == "pve-01"`,
  `lan:5` unidentified, `lan:4` nolink.
- `cd frontend && npm run lint && npm run typecheck && npx vitest run && npm run build` green.
- Share key (GET-only) can read `/ports`; PUT/DELETE with share key -> 403/401 like other writes.
