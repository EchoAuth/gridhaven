# Gridhaven - plan

Status markers: `[ ]` todo, `[~]` in progress (spec in NEXT.md), `[x]` done.
Each milestone is one coding session and leaves `main` green (lint + tests + build).

- [x] 1. Repo skeleton and CI: `backend/` FastAPI app with `/api/health`, `frontend/` Vite React TS shell, MIT LICENSE, `.env.example`, single app-name config, ruff/pytest/eslint/vitest, GitHub Actions lint+test+build
- [x] 2. Data model and migrations: SQLAlchemy models (canvas, node, link, zone, check, check_result, page, page_revision, user, api_token, setting), Alembic baseline, demo seed command
- [x] 3. REST API for canvases, nodes, links, zones: CRUD + layout save/restore, OpenAPI tags, pytest coverage
- [x] 4. Frontend foundation: design tokens (dark/light CSS variables, accent, type pairing, tabular numerals, 4/8 rhythm), app shell (sidebar, top bar, routing), typed API client, theme toggle
- [x] 5a. Icon set and static faceplates: original SVG icons for 9 node types and 4 link styles, `Faceplate` card, `/dev/faceplates` gallery
- [x] 5b. Custom @xyflow node and edge components using `Faceplate`
- [x] 6a. Canvas screen: `/canvas/:id` renders canvas from API, drag nodes/zones, minimap, explicit Save layout with dirty indicator, canvas list rows open the canvas
- [x] 6b. Canvas interactions: connect handles create links via API, dropping a node into/out of a zone updates `zone_id`, canvas switcher in top bar
- [x] 7. Node and link editor: side panel forms (create/edit/delete), validation, empty/loading/error states
- [x] 8. Canvas search, keyboard shortcuts (/ , n, g c) and command palette
- [x] 9. Canvas export PNG/SVG and JSON layout export/import
- [x] 10. Status check engine: ICMP ping, TCP port, HTTP(S) status/keyword checks, async scheduler with per-check interval, results history with retention
- [x] 11a. Live status: SSE endpoint `/api/events` for check state changes, live node status badges on the canvas, connection indicator
- [x] 11b. Checks in node panel: list/add/edit/delete checks, run now, history sparkline and results table
- [x] 12. Discovery scanner backend: subnet scan via nmap when present, pure-Python fallback, scan jobs API, review queue (accept/ignore)
- [x] 13. Discovery UI: start scan, progress, review queue screen, accept onto chosen canvas
- [x] 14a. Imports backend: JSON and CSV parsing, `/api/imports` with dry-run preview and commit, match-by-ip/hostname upsert, pytest coverage
- [x] 14b. Imports UI: `/import` screen (upload or paste, choose canvas, dry-run preview table with errors, commit), sidebar + palette entry
- [x] 15a. Proxmox VE import backend: `POST /api/discovery/proxmox` with read-only API token (never stored or echoed), PVE nodes/VMs/LXCs into the review queue as `source=proxmox`, accept creates `virtual` links to the parent host, pytest with mocked PVE API
- [x] 15b. Proxmox VE import UI: "Import from Proxmox" form on the Discovery screen (URL, token id, secret, verify TLS), result summary, review queue shows source/kind/parent, palette entry
- [x] 16. Documentation backend: pages per device and free-form, revisions, `[[wiki links]]` with backlinks, FTS5 search API
- [x] 17a. Documentation UI core: `/docs` page list, create/delete, `/docs/:slug` markdown editor with explicit save, 409 conflict handling, unsaved-changes guard, preview with `[[wiki links]]`, links/backlinks
- [x] 17b. Documentation history: History view in the page editor, revision list, line diff vs current, restore with 409 handling
- [x] 17c. Documentation search and entry points: full-text search box on `/docs` with highlighted snippets, palette entries (search docs, new page), "Docs" button in the node panel opening or creating the device page
- [x] 18a. Auth backend core: single admin (argon2), first-run setup, login/logout, signed session cookie, every `/api` route except health/meta/auth requires a session, pytest fixtures updated
- [x] 18b. API tokens and share link backend: `/api/tokens` create/list/revoke (Bearer auth, hash only stored, secret shown once), read-only share key (`/api/share` enable/rotate/disable, GET-only access with key), `gridhaven reset-admin` CLI
- [x] 18c. Auth UI: first-run setup screen, login screen, logout in top bar, route guard on 401, read-only share view (`/share/:key`) with editing hidden
- [x] 19a. System info and tunnel status backend: `GET /api/system` (app info, uptime, tunnel state from cloudflared `/ready` + metrics, token never exposed), `GRIDHAVEN_TUNNEL_METRICS_URL`, typed client methods for system/tokens/share, pytest with mocked metrics
- [x] 19b. Settings screen UI: `/settings` with API tokens management (create, show-once secret, revoke), share link (enable/rotate/disable, copy), app info, tunnel state card; palette entry
- [x] 20. Docker: multi-stage Dockerfile (frontend build served by backend), non-root, healthcheck, compose with `app` + `data` volume + `cloudflared` under profile `tunnel`, multi-arch build and GHCR publish on tag
- [x] 21. Bare-metal installer: `scripts/install.sh` (Debian/Ubuntu, release tarball, systemd unit, idempotent, `update`, optional cloudflared service when token set), release tarball CI job
- [x] 22. Proxmox LXC script: `scripts/proxmox-lxc.sh` (flags/prompts for CTID, storage, bridge, cores, RAM, disk; unprivileged Debian 12/13; runs install.sh inside; `update`), shellcheck in CI
- [x] 23. Docs: docs/cloudflare-tunnel.md, docs/configuration.md, docs/api.md, CONTRIBUTING.md
- [x] 24a. Polish, layout and accessibility: every screen usable at 390 px (no horizontal page scroll), skip link, visible focus rings, landmarks/labels, icon-button names, axe-style vitest checks
- [x] 24b. Polish, content and performance: purposeful empty states review, demo seed review (checks + linked pages), `/dev/*` routes dev-only, route-level code splitting, bundle budget
- [x] 25. README: real UI screenshots (Playwright script), install, configuration table, tunnel setup, contributing; final definition-of-done check
- [x] 26a. Theme tokens and engine: 7 theme token files (Graphite, Paper, Blueprint, Phosphor, Dusk, Slate Contrast, Ink) in `frontend/src/themes/`, theme registry, runtime CSS variable application, System option, localStorage persistence, no-flash inline boot script, contrast test that fails below AA (AAA for Slate Contrast)
- [x] 26c. PRIORITY canvas auto-layout: dagre two-level top-down layout (zones sized to children, 80/48 spacing, 24 px padding, no node or zone overlaps), `layout_saved` canvas flag + migration, demo seed without manual positions, auto-run on first load, "Auto layout" button + `l` key with undo, Playwright overlap check on the rendered demo canvas
- [ ] 26d. PRIORITY canvas visual cleanup: hidden handles until hover/connect, links parent-bottom to child-top (bezier, thin uniform stroke, no arrowheads, parallel offset), edge labels hidden by default with hover/selection/toggle, colour per node type (outline + tinted icon), pill card with 600 name, mono IP, status dot top right, service chips, soft tinted zones with label top left, small themed minimap/controls, fit-to-view on load, before/after screenshots
- [ ] 26b. Theme persistence and switchers: server-side `ui.theme` setting via `GET/PUT /api/settings/ui`, client sync with localStorage fallback, top-bar quick switcher (menu of all themes + System), palette commands `theme: <name>`
- [ ] 27. Theme picker in Settings: live preview cards of each theme rendered from the real canvas components, keyboard accessible
- [ ] 28. Canvas redesign A: theme-aware faceplates and link styles, orthogonal routing, edge labels, zones as containers, status halo with non-colour cues, background pattern choice
- [ ] 29. Canvas redesign B: snap and alignment guides, multi-select align/distribute, undo/redo, auto-layout, level-of-detail zoom, node detail drawer
- [ ] 30. Export and README refresh: PNG/SVG export honours active theme, README screenshots of every theme from the real UI
