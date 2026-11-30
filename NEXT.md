# Proxmox VE import UI (15b)

## Goal
Let the user pull a Proxmox VE inventory from the Discovery screen through the existing backend
`POST /api/discovery/proxmox` (15a). Show a result summary, then refresh the review queue. The queue
must make the source, the kind and the parent of Proxmox rows readable. Frontend only. No backend change.

## API (already exists)
`POST /api/discovery/proxmox` body `{base_url, token_id, secret, verify_tls}` returns 200
`{created, updated, nodes, vms, containers}`. It returns 422 on validation and 502 `{"detail": msg}` when PVE fails.
Proxmox rows are `DiscoveredHost` with `source:"proxmox"` and
`meta.proxmox = {key, kind:"node"|"qemu"|"lxc", vmid, pve_node, parent_key, status, cpus, maxmem}`. `ip` may be `""`.

## Files
- `frontend/src/api/types.ts`: add `ProxmoxImportBody`, `ProxmoxImportResult`, `ProxmoxMeta` (the shape above).
- `frontend/src/api/client.ts`: add `api.discovery.proxmox(b) => request<ProxmoxImportResult>("POST", "/discovery/proxmox", b)`.
- NEW `frontend/src/discovery/ProxmoxForm.tsx`, props `{ onImported(r: ProxmoxImportResult): void; urlRef?: RefObject<HTMLInputElement> }`.
  - Fields: API URL (placeholder `https://pve.lan:8006`), Token ID (placeholder `root@pam!gridhaven`),
    Secret (`type="password"`, `autoComplete="off"`), checkbox "Verify TLS certificate" (on by default).
    Add helper text under the token: "Use a read-only token (PVEAuditor role). The secret is sent once and never stored."
  - Client validation that mirrors the backend: the URL matches `^https?://\S+$`, the token matches
    `^[^@\s]+@[^!\s]+![^\s]+$` ("Format is user@realm!tokenname"), and the secret is non-empty. Show errors inline
    with `aria-invalid` and `aria-describedby`, using the same pattern as ScanForm.
  - Submitting: the button reads "Importing..." and is disabled. On success, clear the secret field (keep URL and token id)
    and call `onImported`. On ApiError, show `err.message` in a `role="alert"` block above the button.
  - Never put the secret into localStorage, the URL, console output or a notice. You may persist the URL and token id
    in localStorage key `gridhaven.proxmox.last` as `{base_url, token_id, verify_tls}`.
- NEW `frontend/src/discovery/ProxmoxForm.test.tsx` (vitest + testing-library, mock `api`).
- `frontend/src/pages/Discovery.tsx`: below the "New scan" panel, add `<section className="panel" aria-labelledby="pve-title">`
  with h2 "Import from Proxmox" and the form. On success, show a summary line in the panel (`role="status"`):
  "3 nodes, 12 VMs, 4 containers. 15 new, 4 updated in the review queue." Use correct singular/plural and tabular numerals.
  Then bump `refreshKey` and set `reviewId` to null so the queue shows every pending row.
  Read `location.state.focusProxmox` the same way as `focusScan` and focus the URL input.
- `frontend/src/discovery/ReviewQueue.tsx`:
  - Add a "Source" column after Type. It shows `Scan` or `Proxmox`, and for Proxmox rows the kind as well:
    `Proxmox node`, `Proxmox VM 101`, `Proxmox LXC 105` (vmid with class `num`).
  - Hostname cell: for Proxmox guests, add a dim second line `on {pve_node}` (the parent).
  - IP cell: when `ip` is empty, render `<span className="dim">Unknown</span>`.
  - Every aria-label that uses `h.ip` (select, type, accept, ignore, delete) must fall back to `h.hostname || "host " + h.id`.
  - Add a source filter (segmented or select: All / Scan / Proxmox) next to the status tabs. Filter client-side.
- `frontend/src/discovery/discovery.css`: styles for the new panel, the summary and the two-line hostname cell.
  Use tokens only, with no new colours.
- `frontend/src/app/AppShell.tsx`: palette command `{id:"discovery:proxmox", label:"Import from Proxmox", group:"Devices"}`
  that navigates to `/discovery` with state `{ focusProxmox: Date.now() }`.
- Update `ReviewQueue.test.tsx` and `AppShell.test.tsx` where needed.

## States
- Form idle, form submitting, form with field errors, form with a server error (502 message), and success with the summary.
- Review queue: the existing empty, loading and error states stay. When the Proxmox filter is active and there are
  no rows, show the empty text "No Proxmox devices pending. Import from Proxmox on the left." in place of the generic one.

## Taste-skill rules
This is a calm, dense ops-console form: labels above inputs, 4/8 px spacing, mono font for the URL, token id and IPs,
tabular numerals in the summary, and one accent colour on the primary button only. Do not add icons or emoji to the
panel title. Do not use cards inside cards. The error colour comes from the existing tokens. At 390 px the side
panels stack and the table scrolls horizontally inside `dq__scroll`.

## Acceptance criteria
1. `make lint test build` (or the frontend and backend equivalents in the Makefile) passes.
2. ProxmoxForm tests: an invalid token id shows the format error and makes no API call. A valid submit calls
   `api.discovery.proxmox` with `{base_url, token_id, secret, verify_tls:true}`. Unchecking TLS sends `verify_tls:false`.
   A 502 ApiError message is shown in an alert. After success the secret input is empty, and
   `localStorage` never contains the secret string.
3. ReviewQueue test: a proxmox LXC row with `ip:""` renders "Proxmox LXC 105", "on pve1" and "Unknown", and its
   Accept button has an accessible name that contains the hostname. The source filter "Proxmox" hides scan rows.
4. Discovery page test (or ProxmoxForm with page integration): the summary text appears after a successful import.
5. The palette contains "Import from Proxmox". Running it lands on /discovery with the URL input focused.
6. No file under `.github/workflows/` is touched.
