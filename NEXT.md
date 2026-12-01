# IP addresses backend (33b1)

Goal: data model and API for VLANs, subnets, DHCP leases, used/free counts and IP conflict detection.
Backend + typed client only, no UI (that is 33b2). Follow the style of `api/racks.py` / `models/rack.py`.

## Files
- `backend/gridhaven/models/ipam.py` (export from `models/__init__.py`): `Vlan` (id, canvas_id FK CASCADE,
  vid int 1..4094, name str(80), notes text; unique canvas_id+vid), `Subnet` (id, canvas_id FK CASCADE,
  cidr str(64) normalised via `ipaddress.ip_network(strict=False)`, name str(80), vlan_id FK vlans SET NULL,
  gateway str(64) "", dhcp_start/dhcp_end str(64) "", notes; unique canvas_id+cidr), `IpLease` (id, canvas_id
  FK CASCADE, ip, mac lowercased colon form, hostname, expires_at nullable, source "dhcp"|"manual",
  imported_at; unique canvas_id+ip+mac). All with TimestampMixin.
- `backend/gridhaven/migrations/versions/0018_ipam.py` (down_revision "0017"; lines <= 100 chars, ruff clean).
- `backend/gridhaven/ipam/__init__.py`, `ipam/calc.py` (pure: size/used/free, address view, conflicts),
  `ipam/leases.py` (pure parsers).
- `backend/gridhaven/schemas/ipam.py`, `backend/gridhaven/api/ipam.py` (router tag "ip"), registered on
  the `protected` router in `main.py`.
- `backend/gridhaven/seed.py`: demo VLANs 1 "lan", 20 "servers", 30 "iot" and subnets 192.168.1.0/24,
  192.168.20.0/24, 192.168.30.0/24 (gateway .1, DHCP .100-.199) on the demo canvas.
- `frontend/src/api/types.ts`, `frontend/src/api/client.ts`, `frontend/src/api/client.test.ts`.
- `backend/tests/test_ipam_calc.py`, `test_ipam_leases.py`, `test_api_ipam.py`.

## API
- `GET /api/vlans?canvas_id=` -> `VlanOut[]` {id, canvas_id, vid, name, notes, subnet_count};
  `POST /api/vlans`, `PATCH /api/vlans/{id}`, `DELETE /api/vlans/{id}` (204; subnets keep, vlan_id null).
- `GET /api/subnets?canvas_id=` -> `SubnetOut[]` sorted by network address: {id, canvas_id, cidr, name,
  vlan_id, vlan_vid, gateway, dhcp_start, dhcp_end, notes, size, used, free, utilisation (0..1),
  conflict_count}. `GET/PATCH/DELETE /api/subnets/{id}`, `POST /api/subnets`.
  Validation (422): bad CIDR, overlap with another subnet on the same canvas, gateway/dhcp bounds outside
  the subnet, dhcp_start > dhcp_end, vlan from another canvas. Duplicate cidr -> 409.
  size: IPv4 usable hosts (num_addresses - 2 for prefix <= 30, else num_addresses); IPv6 capped at 2**32
  for display. used = distinct IPs inside the subnet held by nodes or unexpired leases.
- `GET /api/subnets/{id}/addresses` -> `AddressOut[]` sorted by IP, only used addresses plus the gateway:
  {ip, node_id, node_label, node_type, mac, lease_hostname, lease_expires_at, lease_source,
  in_dhcp_range, is_gateway, conflict}.
- `GET /api/ip/conflicts?canvas_id=` -> `ConflictOut[]` {ip, kind, node_ids, macs, detail}. Kinds:
  `duplicate_node_ip` (two non-`service` nodes share an IP; `service` nodes inherit their host's IP and are
  ignored, so the demo grafana/vm-docker pair is NOT a conflict), `lease_mac_mismatch` (lease MAC differs
  from the node's non-empty MAC at that IP), `lease_duplicate_ip` (two unexpired leases, different MACs),
  `outside_subnet` is NOT a conflict.
- `GET /api/ip/leases?canvas_id=&subnet_id=`, `DELETE /api/ip/leases/{id}` (204).
- `POST /api/ip/leases/import` {canvas_id, format: "dnsmasq"|"isc"|"csv", content (<= 1 MB),
  dry_run: bool} -> {created, updated, unchanged, errors: [{line, message}], leases: LeaseOut[]}.
  dry_run writes nothing. Upsert key canvas_id+ip+mac. dnsmasq: `<epoch> <mac> <ip> <host|*> <id>`;
  ISC: `lease <ip> { ... hardware ethernet <mac>; client-hostname "<h>"; ends <w> YYYY/MM/DD HH:MM:SS; }`;
  CSV with header `ip,mac,hostname[,expires]` (ISO 8601). Invalid IP/MAC lines become errors, not 500s.
- Client: `listVlans, createVlan, updateVlan, deleteVlan, listSubnets, getSubnet, createSubnet,
  updateSubnet, deleteSubnet, listSubnetAddresses, listIpConflicts, listLeases, deleteLease, importLeases`.

## Acceptance criteria
1. `cd backend && ruff check . && ruff format --check . && pytest` pass; `alembic upgrade head` then
   `downgrade -1` and `upgrade head` work on a fresh DB.
2. Overlapping subnet (10.0.0.0/24 vs 10.0.0.128/25) -> 422; same subnet on another canvas -> 201.
3. /24 with 3 node IPs and 1 unexpired lease on a 4th IP: size 254, used 4, free 250; expired lease
   not counted.
4. Conflicts: two hosts on one IP -> `duplicate_node_ip`; demo seed canvas returns no conflicts.
5. Each parser has a fixture test (2+ valid lines, 1 invalid line reported with its line number);
   dry_run leaves the leases table empty; re-import reports `unchanged`.
6. All endpoints 401 without a session; client.test.ts covers every new method's path and verb;
   `cd frontend && npm run lint && npm run typecheck && npm test && npm run build` pass.
