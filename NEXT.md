# Sources UI (31d6)

Goal: expose the 31d4/31d5 backends in the UI. Per-device SNMP settings in the device drawer
(save, test, poll now, last poll), consistent source chips for every port source, and a canvas-level
"Unresolved neighbours" panel with "Add as device", which re-resolves after the device is created.

## Backend (small)
- `backend/gridhaven/api/canvases.py`: add `POST /api/canvases/{id}/neighbours/resolve`. It loops over
  the same rows `unresolved_neighbours` selects and calls `neighbours.resolve(session, node, item)`
  for each, with an item built from the row (chassis_id=remote_chassis_id, port_id=remote_port_id,
  name=remote_name, ip=remote_ip, macs=remote_macs). Set `connected_node_id`/`connected_port_key` on
  a hit, commit once, and return `{"checked": int, "resolved": int}` (new schema `ResolveResult` in
  `schemas/port.py`). It requires a real user, so the share key gets 401/403 like the snmp routes.
- `backend/tests/test_api_observations.py`: an ingest with an unknown MAC leaves the row unresolved.
  Creating a node with that MAC, then calling resolve, returns resolved=1, and the unresolved list
  is then empty. Also test 404 for an unknown canvas.

## Frontend files
- `frontend/src/api/types.ts` + `client.ts`: `ResolveResult`, `api.resolveNeighbours(canvasId)`.
  Add a client test.
- `frontend/src/ports/SourceChip.tsx` (new): `<SourceChip source observedAt? />`. It renders one chip
  with the source label (`LLDP`, `CDP`, `MAC`, `ARP`, `SNMP`, `Cable`, `Manual`) and a `title` built
  from `formatAgo`. Each source has a distinct border style in `ports.css`, driven by theme tokens and
  never hard-coded hex values. The text label is always present, so the chip does not rely on colour
  alone. Use it in `PortTable.tsx` (replace the inline spans) and in the unresolved list.
- `frontend/src/ports/SnmpSection.tsx` (new) + `useSnmp.ts`: drawer section "SNMP" placed after Ports.
  Hide it when `readOnly`.
  - States: loading (skeleton rows); not configured (GET 404, an empty state with one line, "Poll this
    device read-only over SNMP for ports, LLDP and MAC tables.", and a "Set up SNMP" button); error
    (message + Retry); configured (summary: version, host:port, interval, "Last poll 3m ago",
    "Last OK", and `last_error` in the danger tone when present).
  - Form (edit/setup): enabled, version 2c/3 segmented, host (placeholder = node IP), port, interval_s,
    timeout_s. For 2c: community (password input). For v3: user, auth proto + key, priv proto + key.
    Secret inputs stay empty with placeholder "Stored, leave blank to keep" when `has_secret`.
    Never prefill a secret. Explicit Save, then Cancel, then Remove (with a confirm step). Show 422
    `detail` inline at the field or the top of the form.
  - Actions: "Test" shows sys_name, interfaces count, or error inline. "Poll now" shows
    ports_matched, unmatched count, and resolved/unresolved from the lldp/mac results, then refetches
    ports, snmp, and the unresolved list. When poll returns 409 it shows "Pick a device model first"
    with a link to the model picker in the node form. Buttons are disabled with a spinner while in
    flight.
- `frontend/src/canvas/UnresolvedNeighbours.tsx` (new): a collapsible panel under `RecentChanges` in
  `pages/CanvasView.tsx`, built the same way (open state in localStorage
  `gridhaven.unresolved.open`, count in the header). Hidden in the share view.
  - Rows: the observing device and port (button that opens that device's drawer), SourceChip, remote
    name / IP / first MAC / chassis (mono, tabular), seen ago, and an "Add as device" button.
  - "Add as device" opens the existing create-node panel prefilled with
    label=name||ip||mac, hostname=name, ip, mac=first MAC (extend the `create-node` panel mode with an
    optional `prefill: Partial<NodeCreate>` passed to NodeForm as initial values). On successful
    create, call `resolveNeighbours`, then refetch the list and the canvas links.
  - States: loading (2 skeleton rows), empty ("Every observed neighbour matches a device."),
    error (message + Retry).

## Acceptance criteria (testable)
1. `ruff`, `pytest`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` all pass.
2. The new pytest resolve cases above pass.
3. Vitest `SnmpSection.test.tsx`: the 404 response shows the empty state; Save sends PUT without
   empty secret fields; `has_secret` shows the placeholder and no value; Test and Poll now render
   results; a 409 on poll shows the model hint; readOnly renders nothing.
4. Vitest `UnresolvedNeighbours.test.tsx`: the panel shows the empty, loading and error states and
   lists rows. Clicking "Add as device" calls `onAdd` with the prefill. After `onCreated`,
   `resolveNeighbours` runs and the list is refetched.
5. Vitest `SourceChip.test.tsx`: every `PortSource` renders its label text. The PortTable snapshot is
   updated.
6. Existing axe-style checks pass for the drawer with the SNMP section and for the panel.
7. At 390 px the SNMP form and the unresolved list cause no horizontal page scroll (rows wrap and the
   table sits inside an overflow container).

## Taste-skill rules
A dense, calm ops-console look. Use 4/8 px spacing tokens, tabular numerals for counts and ages,
and a mono font for IP/MAC/chassis. Use one accent colour, for the primary Save only. Status uses
colour plus a text label. No emoji, gradients or glass effects. Empty states each say one useful
thing. All themes come from CSS variables, so check the screens in a light theme and a dark theme.
Every icon-only button needs an accessible name, and focus rings must stay visible.
