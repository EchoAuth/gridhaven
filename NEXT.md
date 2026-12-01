# 31b2 Front-panel renderer, /models catalog page, model picker

Goal: draw a device's real front panel from its catalog model (31b1 backend, `api.models.*` client already
exists), show it in the device drawer, add a read-only `/models` catalog page and pick a model in the node form.
No port state data exists yet (that is 31c): the renderer takes an optional per-port state map, default `nolink`.

## Files
- `frontend/src/models/panelLayout.ts` (+ `.test.ts`): pure `panelLayout(model: DeviceModel): PanelLayout`.
  Groups left to right in `groups` order, 12 px gap between groups; inside a group use each port's `row`/`col`.
  Port box: rj45/console/mgmt/usb 18x14, sfp/sfp_plus/sfp28 22x14 (cage), qsfp 28x14; 4 px gaps; number label
  above row 0 and below the last row. Returns `{ width, height, ports: {number,label,group,type,poe,x,y,w,h,labelY}[] }`.
  Must never overlap two ports (test every built-in-shaped fixture: 8-port, 24+2 SFP, odd_top 2-row 48, UDM-Pro mixed).
- `frontend/src/models/FrontPanel.tsx` (+ `.test.tsx`, `front-panel.css`): props
  `{ model: DeviceModel; states?: Record<string, "known" | "unidentified" | "nolink">; compact?: boolean; onPortClick?(label) }`.
  SVG with `viewBox`, chassis rect using faceplate tokens, RJ45 drawn with latch notch, cages as wider rounded
  outlines, PoE mark = small bolt glyph under the port. States: known = filled `--status-up`, unidentified =
  dashed outline amber/degraded token, nolink = hollow muted outline (non-colour cue on every state).
  Each port is a `<g>` with `<title>` "Port 5 - RJ45 1G - PoE - no link". Root `role="img"` with an aria-label
  summary ("24 x RJ45 1G, 2 x SFP+ 10G, PoE on 24"). Wrapper scrolls horizontally inside itself only.
  Compact legend (3 states + PoE) below unless `compact`.
- `frontend/src/models/useModel.ts`: fetch + in-memory cache by slug (drawer opens repeatedly).
- `frontend/src/canvas/DeviceDrawer.tsx` (+ test): if `node.model_slug`, section "Front panel" under the header
  showing vendor + name and `<FrontPanel>`; loading skeleton the panel height; error line "Model unavailable"
  with Retry; no section when no slug. Header model text prefers catalog `vendor name` over free-text meta model.
- `frontend/src/canvas/NodeForm.tsx` (+ test): new "Device model" field above the free-text Model field:
  searchable select (`api.models.list({q})`, grouped by kind, "None" option) writing `model_slug`. Rename the
  old field label to "Model (free text)". Save sends `model_slug` (null for None) in create and PATCH.
- `frontend/src/pages/Models.tsx` (+ `.test.tsx`, `models.css`): routes `/models` and `/models/:slug`, lazy.
  Master-detail: left list (search box, kind filter chips, rows: vendor/name, kind, mono port count, "Built-in"
  tag), right detail: FrontPanel + groups table (id, type, count, start, numbering, speed, PoE) + port count.
  Below 720 px the detail stacks under the list. Read-only (editor is 31b3): no edit buttons yet.
- `frontend/src/routes.tsx`, `frontend/src/app/AppShell.tsx` (nav "Models" after Docs, own original SVG icon
  in `frontend/src/icons/`), `frontend/src/app/commands.tsx` ("Go to Models").
- `backend/gridhaven/seed.py`: set `model_slug` on demo nodes: edge-gw `ubiquiti-udm-pro`, core-sw
  `mikrotik-crs326-24g-2s`, ap-hall `ubiquiti-u6-lite`, nas-01 `synology-ds920`. Update the seed test.
- `frontend/scripts/models-shot.mjs` + npm script `shot:models`: real backend, Graphite and Paper,
  writes `docs/screenshots/models-catalog.png` and `docs/screenshots/drawer-front-panel.png` (core-sw drawer).

## API used (exists, do not change)
`GET /api/models?kind=&q=` -> DeviceModelSummary[]; `GET /api/models/{slug}` -> DeviceModel (with expanded
`ports[]` row/col); node `model_slug` on POST/PATCH `/api/nodes` (422 for unknown slug).

## States (every screen)
- /models empty (no match): "No models match \"q\"" + Clear filters button. Loading: 6 skeleton rows.
  Error: message + Retry. No selection: detail shows "Select a model to see its front panel".
- Drawer: skeleton / error+Retry / hidden when no model. Node form picker: loading text, error with retry.

## Taste-skill rules
Tool-like dense console, tokens only (no hard-coded hex outside theme files), one accent, tabular mono
numerals for port numbers and counts, 4/8 px rhythm, no emoji, no gradients, no glassmorphism, works in all
7 themes, 390 px with no page-level horizontal scroll, visible focus rings, icon buttons named.

## Acceptance
1. `cd frontend && npm run lint && npm run typecheck && npm test && npm run build` pass; bundle budget passes.
2. `cd backend && ruff check . && pytest` pass.
3. panelLayout tests: no overlapping port boxes; odd_top 48 port puts 1 above 2; group order preserved;
   width grows with port count.
4. FrontPanel tests: renders exactly `ports.length` port groups; PoE glyph count equals PoE ports; each state
   gives a distinct class and dash/fill cue; aria-label summary text as above.
5. Drawer test: model_slug -> "Front panel" section with SVG; fetch error -> "Model unavailable" + Retry works.
6. NodeForm test: choosing a model sends `model_slug` in PATCH; choosing None sends `null`.
7. Models page tests: list, kind filter, search empty state, `/models/:slug` shows detail, error + Retry.
8. `npm run shot:models` exits 0 and writes both PNGs; `npm run check:layout` still exits 0.
