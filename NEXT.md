# 35d4 Model comparison view

Goal: compare two to four catalog models side by side at `/models/compare?slugs=a,b,c`, with rows that differ
highlighted. Users pick models from the `/models` list. Frontend only; reuse `api.models.get(slug)`. No backend changes.

## Files
- `frontend/src/models/compare.ts` (new): pure helpers.
  - `parseSlugs(param: string | null): string[]`: split on `,`, trim, drop empties and duplicates, keep the first 4.
  - `type CompareRow = { section: "General" | "CPU" | "Memory" | "Storage" | "Network" | "Power" | "Physical" | "Source"; label: string; values: string[]; differs: boolean }`
  - `compareRows(models: DeviceModel[]): CompareRow[]`. Rows: Vendor, Kind, Family, Form factor, Release year,
    Height (U), Ports; CPU options (one line per option, `name cores/threads base-boost GHz TDP W`); RAM type,
    slots, max GB, speed MT/s; M.2 NVMe, M.2 SATA, 2.5" bays, 3.5" bays, PCIe; NICs (`2 x 2.5 GbE`, reuse
    `gbpsText` from `hardware/format.ts`), PoE budget W; Power W, power type, vPro/AMT; Dimensions mm (WxDxH),
    weight kg, Video, USB; Verified, Source. Missing values render as `—`. Drop a row when every model has `—`.
    `differs` = values are not all equal (string compare after formatting).
  - `useCompareSelection()` hook: selected slugs in `sessionStorage` key `gridhaven.models.compare`,
    `toggle(slug)`, `clear()`, `has(slug)`, max 4 (toggle beyond 4 is a no-op and returns false).
- `frontend/src/models/compare.test.ts` (new): vitest for `parseSlugs`, `compareRows` (diff flags, all-empty
  row dropped, `—` for missing, CPU/NIC formatting), selection cap at 4.
- `frontend/src/pages/ModelCompare.tsx` (new) + `frontend/src/models/compare.css` (new).
- `frontend/src/pages/ModelCompare.test.tsx` (new): mocked `api.models.get`.
- `frontend/src/routes.tsx`: add lazy `{ path: "models/compare", element: <ModelCompare /> }` BEFORE `models/:slug`.
- `frontend/src/pages/Models.tsx`: per-row "Compare" toggle button and a compare tray.
- `frontend/src/app/AppShell.tsx`: palette command `id: "models:compare"`, label `Models: compare selected`,
  group Navigate, navigates to `/models/compare?slugs=<selection>` (or `/models/compare` when empty); hidden in read-only/share.
- `docs/pages.md`: add a "Compare models" bullet under `### Models`.

## Screen: /models/compare
- Header: h1 `Compare models`, back link `Back to catalog` (`/models`), toggle `Only differences` (aria-pressed).
- Table: first column row labels (sticky left), one column per model; column header = vendor + name linking
  to `/models/<slug>`, plus a `Remove` icon button (aria-label `Remove <name> from comparison`) that rewrites
  `slugs` with `replace`. Section rows (`<th scope="rowgroup">`) group rows by `section`.
- Differing rows: tinted background from an existing accent token AND a visible `Differs` marker in the label cell
  (not colour only). `Only differences` hides rows with `differs=false`.
- Numbers in mono with tabular numerals. Table scrolls horizontally inside its own container at 390 px; page
  itself never scrolls horizontally.
- States:
  - Fewer than 2 valid slugs: empty state `Pick two to four models to compare`, button `Open catalog`.
  - Loading: skeleton table (`role="status"`, aria-label `Loading models`).
  - Error: if any fetch fails show `role="alert"` with the message, a `Retry` button, and name the failing slug;
    a 404 slug shows `Model <slug> not found` with a `Remove` action instead of failing the whole page.
- More than 4 slugs in the URL: use the first 4 and show a note `Showing the first 4 models`.

## /models list changes
- Each row gets a small toggle button `Compare` (aria-pressed, aria-label `Compare <vendor> <name>`) outside the
  row link (no nested interactive elements). Disabled with title `Up to 4 models` when 4 are selected and this row is not.
- When 1+ selected, a tray at the bottom of the list: `<n> selected`, `Compare` link (disabled under 2) to
  `/models/compare?slugs=...`, `Clear` button.

## Taste rules (taste-skill): one system (existing `btn` classes, one radius, card style as `/models`), every control
named, visible focus rings, buttons named verb+object, works at 1440/1024/768/390, motion only via existing
transitions and respects `prefers-reduced-motion`.

## Acceptance
1. `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` pass; backend `ruff` and `pytest` unchanged and green.
2. `compareRows` with two models differing only in RAM max returns that row `differs=true`, Vendor `differs=false`.
3. Visiting `/models/compare?slugs=a,b` renders two columns; `Only differences` hides equal rows (test).
4. Remove button on a column updates the URL; dropping to 1 model shows the empty state (test).
5. Selecting 2 rows on `/models` enables the tray `Compare` link with `slugs=a,b`; a 5th selection is blocked (test).
6. One 404 slug shows `Model x not found` while the other columns render (test).
7. Palette lists `Models: compare selected`; `nav.test.ts` still passes (no new nav entry).
