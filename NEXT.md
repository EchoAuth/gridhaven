# IP addresses UI (33b2)

## Goal
An `/ip` screen for one canvas: VLAN and subnet tables with utilisation, a per-subnet address view, a conflicts panel
and a DHCP lease import form with dry-run preview. Backend and typed client already exist (33b1): `api.listVlans/
createVlan/updateVlan/deleteVlan/listSubnets/getSubnet/createSubnet/updateSubnet/deleteSubnet/listSubnetAddresses/
listIpConflicts/listLeases/deleteLease/importLeases`, types `Vlan`, `Subnet`, `SubnetAddress`, `IpConflict`, `IpLease`,
`LeaseImportResult` in `frontend/src/api/types.ts`. Contract: `docs/api.md` "IP addresses". No backend changes.

## Files
- Create `frontend/src/pages/Ip.tsx` (tabs/sections + subnet detail), `frontend/src/pages/SubnetForm.tsx`,
  `frontend/src/pages/VlanForm.tsx`, `frontend/src/ip/LeaseImport.tsx`, `frontend/src/ip/UtilBar.tsx`,
  `frontend/src/ip/ipFormat.ts` (pure helpers), `frontend/src/ip/fixtures.ts`, `frontend/src/ip/ip.css`.
- Tests: `frontend/src/pages/Ip.test.tsx`, `frontend/src/ip/ipFormat.test.ts`, `frontend/src/ip/LeaseImport.test.tsx`.
- `frontend/src/routes.tsx`: lazy `Ip`; paths `ip` and `ip/subnets/:id` in both `appChildren` and `shareChildren`.
- `frontend/src/app/AppShell.tsx`: sidebar "IP addresses" after "Floor plans"; palette `ip:go` "Go to IP addresses",
  `ip:new-subnet` "New subnet" (`/ip?new=subnet`), `ip:import-leases` "Import DHCP leases" (`/ip?import=1`). Update AppShell tests.
- `frontend/src/icons/nav.tsx`: new original `IpIcon`, same stroke style as siblings.
- `frontend/src/test/a11y.test.tsx`: add `/ip` and `/ip/subnets/1`.

## ipFormat.ts (pure, unit-tested)
- `utilPercent(u: number) -> string` e.g. 0.4567 -> "46%", clamps 0..1. `utilLevel(u) -> "ok"|"warn"|"full"` (>=0.8 warn, >=0.95 full).
- `compareIp(a, b)` numeric IPv4 compare (IPv6 falls back to string compare). `conflictLabel(kind)`:
  duplicate_node_ip "Two devices share this IP", lease_mac_mismatch "Lease MAC differs from device",
  lease_duplicate_ip "Several leases for one IP".
- `relativeExpiry(iso|null, now) -> string` ("expired", "in 3 h", "in 2 d", "static" for null).

## Behaviour
- Canvas picker at top (`?canvas=<id>`, default first canvas), same pattern as `FloorPlans.tsx`.
- Summary strip: subnet count, VLAN count, total used / total size, conflict count (links to the conflicts section).
- Subnets table: CIDR (mono), name, VLAN vid, gateway, used/free (tabular), `UtilBar` (bar plus text percent, never
  colour alone), conflict badge with count. Row opens `/ip/subnets/:id`. "New subnet" opens `SubnetForm`
  (cidr required; name, VLAN select, gateway, dhcp_start, dhcp_end, notes). Edit and Delete (confirm) per row.
- VLANs table: vid, name, subnet_count, notes; create/edit/delete (confirm says subnets keep, VLAN unset).
- Server 409/422 `detail` shows inline in the open form (field-level when the message names a field, else form-level).
  Update the UI only after 2xx, then refetch.
- Subnet detail: header (CIDR, name, VLAN, gateway, DHCP range, UtilBar), Back link, address table sorted by `compareIp`:
  IP (mono), device (link `/canvas/{canvas_id}?node={node_id}` with node type icon) or lease hostname, MAC (mono),
  tags "gateway", "DHCP range", "lease" + `relativeExpiry`, conflict marker with text. Filter box (IP/host/MAC) and
  "Conflicts only" toggle. Leases section below: `listLeases(canvas, subnetId)` with delete (confirm).
- Conflicts panel on `/ip`: one row per finding: IP, `conflictLabel`, detail, device links for `node_ids`, MACs.
- Lease import (`LeaseImport`, opened from a button or `?import=1`): format select (dnsmasq/isc/csv), textarea plus
  file input (reads text, rejects > 1 MB client-side), "Preview" calls `importLeases({..., dry_run:true})` and shows
  created/updated/unchanged counts, a table of leases and an errors list with line numbers; "Import" (disabled until a
  preview with zero blocking errors exists, re-preview if content changes) calls with `dry_run:false`, then refetches.
- Share mode: tables, detail and conflicts render read-only; every create/edit/delete/import control is hidden.

## States
- Empty canvas (no subnets, no VLANs): one sentence on what this page tracks, buttons "New subnet" and "Import DHCP leases".
- No conflicts: a quiet "No conflicts found" line, not a big panel. Subnet with no used addresses: "No addresses in use yet".
- Loading: skeleton rows, no layout shift. Error: message + Retry. `/ip/subnets/:id` 404: "Subnet not found" + back link.

## Taste rules
Calm dense ops console: theme tokens only (no hard-coded colours; util bar levels use existing status tokens), one
accent, tabular numerals for counts and percentages, mono for IPs/MACs/CIDRs, 4/8 px rhythm, existing radius and
button pair, visible focus rings, names on icon buttons, no emoji, gradients or glass. At 390 px tables scroll inside
their own container, the import form stacks, and the page never scrolls horizontally. Works in all 7 themes.

## Acceptance
1. `cd frontend && npm run lint && npm run typecheck && npx vitest run && npm run build` pass; `cd backend && ruff check . && pytest -q` still pass.
2. ipFormat.test.ts covers utilPercent clamping/rounding, utilLevel thresholds, compareIp ("10.0.0.9" < "10.0.0.10"),
   every conflictLabel, relativeExpiry (null, past, hours, days).
3. Ip.test.tsx (mocked api) covers: empty state, loading, error + Retry, subnet row with "46%" text, create subnet
   calls `createSubnet` with canvas_id, a 422 detail shown in the form, delete VLAN confirm, conflicts rows, subnet
   detail address order and "Conflicts only" filter, 404 state.
4. LeaseImport.test.tsx: Preview calls `importLeases` with `dry_run:true`; errors list shows line numbers; Import
   disabled before preview and after editing content; Import calls with `dry_run:false`.
5. Sidebar has "IP addresses"; palette has the three commands; AppShell tests pass.
6. a11y test passes for `/ip` and `/ip/subnets/1`; in share mode no mutating controls render (test).
7. Do not commit, push or touch git; the loop commits after validation.
