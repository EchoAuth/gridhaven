# Hardware page (35d1)

## Goal
Add Inventory > Hardware at `/hardware`. It shows a fleet-wide totals strip and a sortable table of
installed specs per device, using the existing `GET /api/hardware`, with a CSV export. Frontend only.
Do not change the backend or the API client: `listHardware` and `hardwareCsvUrl` already exist in
`frontend/src/api/client.ts`, and the `Hardware*` types are already in `frontend/src/api/types.ts`.

## API (existing, do not change)
- `GET /api/hardware?zone_id=&tag=&sort=name|cores|ram|storage&dir=asc|desc` returns
  `{ totals: {devices, with_specs, cores, threads, ram_gb, storage_gb}, rows: HardwareRow[] }`.
  Each row has node_id, name, canvas_id, zone_id, model_slug, cpu_model, cpu_cores, cpu_threads,
  ram_installed_gb, ram_slots_free, storage_gb, storage_count, nic_count.
- `hardwareCsvUrl(params)` returns the download href, including the share key when one is set.

## Files
- Create `frontend/src/pages/Hardware.tsx` and `frontend/src/pages/hardware.css`.
- Create `frontend/src/pages/Hardware.test.tsx`.
- Add a `HardwareIcon` to `frontend/src/icons/nav.tsx`. Draw an original SVG chip/board glyph on the
  same 24 px grid and stroke style as the other nav icons.
- In `frontend/src/app/nav.ts`, add to the Inventory group directly after Models:
  `{ to: "/hardware", label: "Hardware", Icon: HardwareIcon, keywords: ["specs", "cpu", "ram", "storage"] }`.
  The palette command comes from nav.ts automatically. The nav and palette tests must stay green.
- In `frontend/src/routes.tsx`, add a lazy `Hardware` route at `/hardware`. Also add it under the share
  route prefix if other Inventory pages (for example Media) are routed there.
- Regenerate any route or nav snapshots that change.

## Screen
- Header: title "Hardware" and a one-line description. On the right, an "Export CSV" link
  (`<a href={hardwareCsvUrl(params)} download>`, styled as a secondary button) that uses the current
  sort and tag.
- Totals strip: six stat cells (Devices, With specs, Cores, Threads, RAM, Storage), with tabular numerals.
  Format RAM in GB and storage as GB below 1000, otherwise TB with one decimal.
- Filters row: a name search input (client-side, case-insensitive substring match on name, cpu_model
  and model_slug) and a tag input (server-side `tag`, debounced 300 ms). Keep both in the URL query
  (`?q=&tag=&sort=&dir=`) so reloading keeps them.
- Table columns: Name, Model, CPU, Cores/Threads, RAM (installed and "n free" slots), Storage
  (total and count), NICs. Name, Cores, RAM and Storage sort server-side through `sort`/`dir`. Make
  these headers buttons with `aria-sort`. The first click on a numeric column sorts desc, the first
  click on Name sorts asc, and a second click flips the direction. Show null values as an em dash in the
  muted colour, not "0". The Model cell links to `/models/:slug` when it is set.
- Clicking a row (or pressing Enter on the focused row) navigates to `${base}/canvas/${canvas_id}?node=${node_id}`.
  Follow the `open()` pattern in `Fleet.tsx`, including the share-view `base`.
- At 390 px the table scrolls horizontally inside its own wrapper and the page itself does not scroll
  sideways. The totals strip wraps to a 2- or 3-column grid.

## States
- Loading: a skeleton totals strip plus 6 skeleton rows of the same height as real rows, with no spinner
  on its own.
- Error: an inline error panel with the message and a Retry button that refetches.
- Empty (totals.devices === 0): a purposeful empty state ("No devices yet") with a link to the Map
  (`/`) and to Import (`/import`).
- No specs (devices > 0 and with_specs === 0): show the table anyway, with a note above it:
  "No installed specs recorded yet. Open a device and add its hardware, or let the node agent fill it in."
- Filtered empty: "No devices match" with a "Clear filters" button.
- Read-only share view: everything works except that no editing exists on this page anyway. CSV carries the share key.

## Taste-skill rules
Calm, dense, tool-like ops console. Use only the existing theme CSS variables (no hard-coded colours) and
one accent colour, used for the sorted-column indicator and focus. Tabular numerals on every number. 4/8 px
spacing rhythm. Right-align numeric columns. No emoji, gradients, glass cards or a centred hero. Show
visible focus rings and make sort headers and rows keyboard reachable. Check all 7 themes for legibility.

## Acceptance criteria
1. `cd frontend && npm run lint && npm run typecheck && npm test && npm run build` all pass, and the
   bundle budget check still passes.
2. Hardware.test.tsx (mocked `listHardware`) covers: loading skeleton; error with Retry calling the API
   again; empty state; no-specs note; totals with formatted RAM/TB; clicking Cores calls `listHardware`
   with `{sort:"cores",dir:"desc"}` and a second click with `dir:"asc"`; name search filters rows
   client-side; Export CSV href includes sort and tag; clicking a row navigates to
   `/canvas/<id>?node=<id>`; an axe-style a11y check passes (same helper as other page tests).
3. The nav and palette tests pass with Hardware in the Inventory group, and every routed page still has
   both a nav entry and a palette command.
4. Against the seeded backend (`make seed` then the dev server), `/hardware` renders the demo devices with
   no console errors. At 390 px width, `document.documentElement.scrollWidth <= 390`.
5. Backend `ruff check`, `ruff format --check` and `pytest` stay green (no backend changes expected).
6. Commit title: `feat: Hardware page (35d1)`.
