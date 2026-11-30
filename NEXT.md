# Proxmox VE import backend (15a)

## Goal
Pull a Proxmox VE inventory (cluster nodes, QEMU VMs, LXCs) with a read-only API token and park it
in the existing discovery review queue (`DiscoveredHost`, `source="proxmox"`). When a VM/LXC is
accepted, link it to its accepted PVE host with a `virtual` link. The token secret is used for one
request only. It is never stored, logged or returned. Backend only. The UI comes in 15b.

## Files
- NEW `backend/gridhaven/discovery/proxmox.py`
  - `@dataclass PveItem(key, kind: "node"|"qemu"|"lxc", name, ip, vmid: int|None, pve_node, parent_key: str|None, status, cpus: int|None, maxmem: int|None)`
  - `async def fetch_inventory(base_url, token_id, secret, verify_tls=True, transport: httpx.AsyncBaseTransport|None=None) -> list[PveItem]`
    - Header `Authorization: PVEAPIToken={token_id}={secret}`, timeout 10 s, base `{base_url}/api2/json`.
    - `GET /cluster/status` gives node IPs (entries with `type=="node"`: `name`, `ip`). Treat a failure as empty.
    - `GET /nodes`, then for each node `GET /nodes/{n}/qemu` and `GET /nodes/{n}/lxc`. Skip `template==1`.
    - For LXC IPs, best effort: `GET /nodes/{n}/lxc/{vmid}/interfaces` and take the first non-loopback `inet` without its `/mask`.
      For QEMU, best effort: `GET /nodes/{n}/qemu/{vmid}/agent/network-get-interfaces`. Ignore every error and use `ip=""`.
    - Keys: node `pve:{node}`, guest `pve:{node}/{vmid}`. Guests set `parent_key="pve:{node}"`.
    - Raise `ProxmoxError(message)` for 401/403 ("Proxmox rejected the token (HTTP 401)"), other non-2xx
      on /nodes, and `httpx.HTTPError` ("could not reach {base_url}"). Messages must never contain the secret.
  - `def store_items(session, items) -> tuple[int, int]` returns (created, updated). It upserts the pending rows
    with `source=="proxmox"` that match `meta_json["proxmox"]["key"]` (compare in Python). It sets `ip`, `hostname=name`,
    `suggested_type` (node->server, qemu->vm, lxc->container), `open_ports=[]`, and
    `meta_json={"proxmox": {key, kind, vmid, pve_node, parent_key, status, cpus, maxmem}}`.
- `backend/gridhaven/schemas/discovery.py`: add
  - `ProxmoxImportBody{base_url: HttpUrl-like str (must start with http:// or https://), token_id: str (pattern `^[^@\s]+@[^!\s]+![^\s]+$`), secret: SecretStr, verify_tls: bool=True}`
  - `ProxmoxImportResult{created: int, updated: int, nodes: int, vms: int, containers: int}`
- `backend/gridhaven/api/discovery.py`
  - `POST /discovery/proxmox` -> 200 `ProxmoxImportResult`. Maps `ProxmoxError` to 502 `{"detail": msg}`.
  - In `_accept`, after the flush, for `host.source=="proxmox"`:
    (a) if `parent_key` is set, find the accepted proxmox host with that key and a `node_id` whose Node is on
    the same canvas, and add `Link(source_id=parent_node, target_id=node, kind=virtual)`.
    (b) if this is a PVE node, link every already-accepted child on the same canvas the same way.
    Never create a duplicate link for the same (source, target).
  - `bulk_hosts`: sort `pending` so proxmox `kind=="node"` rows are accepted first.
  - Copy `meta_json["proxmox"]` into the new Node's `meta_json["proxmox"]`.
- NEW `backend/tests/test_proxmox.py` uses `httpx.MockTransport` with a fake cluster: 2 nodes, 2 VMs, 1 LXC, 1 template.
  Monkeypatch `fetch_inventory` in the API tests so they pass the mock transport.
- `backend/gridhaven/main.py`: no change (the router is already included).

## API
```
POST /api/discovery/proxmox
{"base_url":"https://pve.lan:8006","token_id":"gridhaven@pve!ro","secret":"...","verify_tls":false}
200 {"created":5,"updated":0,"nodes":2,"vms":2,"containers":1}
502 {"detail":"Proxmox rejected the token (HTTP 401)"}
422 bad base_url or token_id
```
`GET /api/discovery/hosts?status=pending` now also returns proxmox rows, with `meta.proxmox` filled in.

## Acceptance criteria (pytest)
1. `fetch_inventory` returns 5 items (template skipped) with the correct kinds, keys, parent_keys and IPs.
   The guest-agent 500 leaves the VM with `ip==""` and does not fail the call.
2. The request header is exactly `PVEAPIToken=gridhaven@pve!ro=<secret>`.
3. 401 from PVE gives a 502 with the detail above. A connection error gives a 502 "could not reach ...". The secret
   string does not appear in any response body or in captured logs (`caplog`).
4. Importing twice gives `created=5` and then `created=0, updated=5`. No duplicate pending rows.
5. Accepting a VM after its host on the same canvas creates one `virtual` link. Accepting the host after
   the VM creates it too. A bulk accept of all 5 creates exactly 3 links. A host on a different canvas gives no link.
6. Bad `token_id` ("noexclaim") or `base_url` ("pve.lan") returns 422.
7. Nothing stores the secret: after the import, no row in `settings` or `discovered_hosts` contains it.
8. `ruff check`, `ruff format --check` and the full `pytest` suite are green. The frontend build is unchanged and green.

## Notes
- No new dependencies (httpx is already in place). No migration is needed (`meta_json` and `source` exist).
- Do not change scan behaviour. Existing discovery tests must still pass unmodified.
- Commit as `feat: Proxmox VE import backend (15a)`.
