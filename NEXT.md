# Discovery UI (13)

## Goal
Replace the `/discovery` placeholder with a working screen: start a subnet scan, watch progress live,
review discovered hosts, and accept them onto a chosen canvas or ignore them. Frontend only. The
backend from milestone 12 already exists. Do not change backend behaviour.

## Existing API (backend/gridhaven/api/discovery.py, schemas/discovery.py), prefix `/api/discovery`
- `POST /scans` {cidr, ports?: int[]} -> 202 ScanJobOut. Returns 422 with detail for a bad or too large CIDR.
- `GET /scans` -> ScanJobOut[]; `GET /scans/{id}`; `POST /scans/{id}/cancel` (409 if finished);
  `DELETE /scans/{id}` 204 (409 while queued/running)
- ScanJobOut: id, cidr, ports, method (`nmap|python`), status `queued|running|done|failed|cancelled`,
  progress 0..1, hosts_found, error, started_at, finished_at, created_at, updated_at
- `GET /hosts?status=pending|accepted|ignored&job_id=` -> DiscoveredHostOut[]: id, job_id, source, ip,
  hostname, mac, vendor, open_ports, suggested_type (NodeType), status, node_id, meta, created_at, updated_at
- `POST /hosts/{id}/accept` {canvas_id, zone_id?, type?, label?, x?, y?} -> 201 NodeRead (409 if not pending)
- `POST /hosts/{id}/ignore` -> host; `DELETE /hosts/{id}` 204
- `POST /hosts/bulk` {ids, action: "accept"|"ignore", canvas_id?} -> {accepted: int[], ignored, skipped}
- SSE `/api/events`: named events `scan.progress` {job_id, progress, hosts_found} and
  `scan.finished` {job_id, status}

## Files
- `frontend/src/api/types.ts`: add `ScanStatus`, `ScanJob`, `ScanCreate`, `DiscoveredHost`, `HostStatus`,
  `AcceptBody`, `BulkBody`, `BulkResult`.
- `frontend/src/api/client.ts`: add `api.discovery = { scans: {list, get, create, cancel, remove},
  hosts: {list(params?), accept(id, b), ignore(id), remove(id), bulk(b)} }` using `request`.
- `frontend/src/discovery/useScanEvents.ts` (+ test): subscribes to EventSource `/api/events` for
  `scan.progress` / `scan.finished`, calls callbacks, closes on unmount. Polls `GET /scans/{id}` every
  2 s as a fallback while a job is running and SSE is not connected.
- `frontend/src/discovery/ScanForm.tsx` (+ test): CIDR input (placeholder `192.168.1.0/24`), optional
  ports field (comma list, client-side check 1..65535, max 64), Start scan button. Server 422 detail is shown inline.
- `frontend/src/discovery/ScanList.tsx`: recent jobs. Each row shows cidr, method, status text and a
  status dot, a progress bar (`role="progressbar"` with aria-valuenow) while running, hosts_found,
  started time, and actions: Cancel when running, Delete when finished (with inline confirm),
  "Review" filters the queue by that job.
- `frontend/src/discovery/ReviewQueue.tsx` (+ test): a table of hosts with a status filter tab
  (Pending default / Accepted / Ignored). Columns: checkbox, type icon (reuse icons from 5a) with
  editable type select, IP (tabular, monospace), hostname, vendor, MAC, open ports (chips), actions.
  Toolbar: target canvas select (from `api.canvases.list`, last choice in localStorage
  `gridhaven.discovery.canvas`), "Accept selected", "Ignore selected", select-all checkbox.
  Accepting a single row with an edited type uses `/accept` with `type`. Bulk uses `/hosts/bulk`.
  After accepting, show a toast or inline notice "N devices added to <canvas>" with an "Open canvas"
  link to `/canvas/:id`. Accepted rows link to their node's canvas.
- `frontend/src/pages/Discovery.tsx` + `frontend/src/discovery/discovery.css`: two-pane layout on
  wide screens (scan form + jobs left, queue right) that stacks below 900 px. Uses tokens only and 4/8 px spacing.
- `frontend/src/routes.tsx`: route `discovery` -> `<Discovery />`. Remove the placeholder entry.
- Command palette (`app/commands.tsx`): add "Go to Discovery" and "Start network scan" (focuses the CIDR input).

## States
- Jobs empty: "No scans yet. Enter a subnet like 192.168.1.0/24 to find devices on your network."
- Queue empty (pending): "Nothing to review. Hosts found by a scan wait here until you accept or ignore them."
- No canvases: the accept buttons are disabled, with the hint "Create a canvas first" linking to `/canvas`.
- Loading: skeleton rows for both lists. Error: inline message plus a Retry button for each pane on its own.
- Running job: live progress bar plus a running found count. When `scan.finished` arrives, refetch the jobs
  and pending hosts. A failed job shows `error` text in the row.
- Bulk actions: buttons stay disabled while a request is in flight. `skipped > 0` is reported in the notice.

## taste-skill rules that apply
Calm, dense ops-console look; no centred hero. Use tabular numerals for IPs, ports, counts and progress. One accent
colour, for the primary action (Start scan / Accept selected) only. Colour is never the only status
signal: pair the dot with text. Every control has a visible label and a visible focus ring. The table scrolls
horizontally inside its pane at 390 px. No emoji. Reuse the button and radius scale from the editor CSS. Respect
reduced motion on the progress bar.

## Acceptance criteria
1. `npm run lint`, `npm run test`, `npm run build` pass in frontend/. Backend `pytest` and `ruff` still pass.
2. Client tests cover these calls: `api.discovery.hosts.list({status:"pending", job_id:3})` requests
   `/api/discovery/hosts?status=pending&job_id=3`, and `api.discovery.hosts.bulk` POSTs the correct body.
3. ScanForm tests: valid submit POSTs `{cidr, ports}`; invalid port shows an inline error and makes no request;
   server 422 detail is shown inline.
4. ReviewQueue tests (mocked fetch): the empty state text appears; rows render; select two plus Accept selected
   POSTs bulk with the chosen canvas_id and shows the added count; Ignore on a row POSTs `/ignore` and removes
   the row; the accept buttons are disabled when there are no canvases; a load error shows Retry, which refetches.
5. useScanEvents test (fake EventSource): a `scan.progress` event updates progress, and `scan.finished` fires
   the callback.
6. Manually: the `/discovery` scan of `127.0.0.1/32` finishes with live progress, and the host shows up in Pending.
   Accept it onto the demo canvas, and the device then appears on that canvas.
