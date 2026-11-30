# Gridhaven - build brief

Build an original, self-hosted web app that maps, documents and watches a homelab. It covers the
same ground as Pouzor/homelable (MIT) but is a clean-room build: do not copy its code, assets or
wording. Own MIT license. Working name: Gridhaven (configurable in one place).

## Product
- Interactive network canvas: nodes (server, VM, container, switch, router, AP, NAS, IoT, service)
  and links (ethernet, wifi, VLAN, virtual). Drag, group by zone/VLAN, search, minimap, PNG/SVG export,
  save/restore layouts, multiple canvases.
- Live status: per-node checks (ICMP ping, TCP port, HTTP(S) status/keyword), interval, history,
  state changes pushed to the UI over SSE or WebSocket.
- Discovery: subnet scan (nmap if present, pure-Python fallback), review queue before anything lands on the canvas.
- Imports: Proxmox VE (API token, read-only), plain JSON/CSV. Stretch: Zigbee2MQTT, Docker socket.
- Documentation: markdown page per device and free-form pages, wiki links `[[page]]`, version history,
  full-text search (SQLite FTS5). Nothing saves behind the user's back.
- Auth: single admin user, argon2 password, session cookie, optional read-only share link with a key.
- REST API with OpenAPI docs; API tokens. Everything in the UI is available through the API.

## Stack
FastAPI + SQLite (SQLModel or SQLAlchemy, Alembic) backend, Python 3.12. Frontend: React + TypeScript + Vite,
@xyflow/react for the canvas, plain CSS variables or Tailwind (your choice, be consistent), no UI-kit
that gives a stock look. Backend serves the built frontend, so one container runs everything.
Tests: pytest, vitest. CI: GitHub Actions (lint, test, build, publish image to GHCR on tag).

## Deployment (hard requirements)
1. **Docker**: multi-stage Dockerfile, `docker-compose.yml` with one `app` service and a `data` volume,
   healthcheck, non-root user, `.env` driven. Image runs on amd64 and arm64.
2. **Proxmox LXC**: `scripts/proxmox-lxc.sh` to run on a PVE host. Creates an unprivileged Debian 12/13
   container (prompts or flags for CTID, storage, bridge, cores, RAM, disk), installs the app from a
   release tarball with a systemd unit, nginx not required. Plus `scripts/install.sh` that does the
   same inside any Debian/Ubuntu machine. Both idempotent; `update` subcommand included.
3. **Cloudflare Tunnel**: `.env` has `CF_TUNNEL_TOKEN=`. If set, the tunnel connects.
   Docker: a `cloudflared` service under compose profile `tunnel`
   (`cloudflare/cloudflared:latest tunnel --no-autoupdate run`, token from env) and a documented
   `COMPOSE_PROFILES=tunnel`. LXC/bare metal: installer fetches the cloudflared binary and creates
   `cloudflared.service` only when the token is present; re-running the installer after adding a token
   enables it. The Settings page shows tunnel state (connected or not, read from cloudflared metrics)
   without ever displaying the token. Document in docs/cloudflare-tunnel.md how to create the tunnel
   and set the public hostname to the app's port.

## Design (taste-skill is mandatory for every UI task)
Better than the reference, and not AI-slop. Calm, dense, tool-like ops console. Dark and light themes
from CSS tokens, one accent colour, a real type pairing, tabular numerals for metrics, 4/8 px rhythm.
Custom node faceplates and icons (SVG, drawn for this project), purposeful empty states, keyboard
shortcuts (/ search, n new node, g then c canvas), command palette. No emoji icons, no purple-blue
gradients, no glassmorphism cards, no centred marketing hero, no lorem ipsum. Responsive down to 390 px.

## Definition of done
Fresh clone, `cp .env.example .env`, `docker compose up -d` shows a working app on :8080 with a
seeded demo canvas; the LXC script is shellcheck-clean; README has screenshots rendered from the real
UI, install, configuration table, tunnel setup, and a contributing guide. Conventional Commits style titles.

## Repo constraint
The GitHub token used to push has no `workflow` scope. Never create files under `.github/workflows/`.
Put CI definitions in `ci/workflows/*.yml` instead and document in the README that they are copied to
`.github/workflows/` on release. Do not mention this constraint anywhere else.

## Canvas and themes (added after the first pass)
The canvas is the product; it must look clearly better than the Homelable docs screenshots.
- **Themes**: at least 7, selectable in Settings, the command palette (`theme: <name>`) and a
  quick switcher in the top bar. Persisted per user (server-side setting, localStorage fallback),
  "System" follows prefers-color-scheme. Required set: Graphite (dark default), Paper (light),
  Blueprint, Phosphor (green terminal), Dusk (warm dark), Slate Contrast (WCAG AAA), Ink (e-ink mono).
  Themes are plain token files (`frontend/src/themes/*.ts`, CSS variables) so a new one is one file.
  Tokens cover surfaces, text, accent, borders, grid/background pattern, node faceplate materials,
  link colours per kind, status colours (up/down/degraded/unknown, never colour-only: also shape/label),
  zone fills, selection, shadows and the type pairing. Every theme must pass AA contrast for text and status.
  Switching is instant, no flash on load, and affects PNG/SVG export (export uses the active theme).
- **Canvas quality**: orthogonal and curved link routing with edge labels and per-kind styles,
  snap-to-grid and alignment guides, zones as labelled containers with collapse, auto-layout
  (dagre or elkjs) as an undoable action, multi-select with align/distribute, undo/redo,
  level-of-detail (zoomed out shows icon and status only, zoomed in shows ports, IP, services),
  status halo and animated link flow only when `prefers-reduced-motion` allows, node detail drawer,
  smooth focus-on-search, background grid/dots/lines as a theme choice.

## Canvas layout (hard requirement, from review of the first build)
The first build looked cluttered: nodes overlapped, links ran through zones and each other, edge
labels stacked on top of one another, there was no visible hierarchy. Target: a calm top-down
topology like a clean tree diagram.
- **Default layout is hierarchical top to bottom** (internet/gateway at the top, then switch, then
  hosts, then VMs/containers/services), computed with elkjs or dagre. Generous spacing: at least
  80 px between ranks and 48 px between siblings. **No two nodes ever overlap**; the validator checks
  bounding boxes of the rendered demo canvas and fails on any overlap or on any node outside its zone.
- Links leave from the bottom handle of the parent and enter the top handle of the child, smooth
  bezier or orthogonal with rounded corners, uniform thin stroke, no arrowheads by default.
  Links never cross a node. Parallel links are offset. **Edge labels are hidden by default** and show
  on hover/selection or when the label toggle is on; they never overlap a node or another label.
- Handles (ports) are invisible until hover or while connecting, not a dot on every side.
- **Colour by node type**, one hue per type (router/gateway neutral, switch green, hypervisor orange,
  VM/container blue, service violet, NAS teal, IoT amber), applied as a 1.5 px outline and tinted icon,
  consistent across themes. Pill/rounded card, name in 600 weight, IP in monospace beneath, a
  single small status dot top right that never covers text. Optional service rows (SSH 22,
  Proxmox 8006) appear inside the card of hosts, as chips.
- Zones are soft tinted rounded containers sized to their children with 24 px padding, label top left,
  and do not overlap each other. Never a dashed blue rectangle crossing other nodes.
- "Auto layout" button and key `l` re-run the layout (undoable); first load of any canvas without saved
  positions runs it automatically. The demo seed must render as a clean tree with no manual positions.
- Minimap and zoom controls stay small, bottom right, themed. Fit-to-view on load with padding.
