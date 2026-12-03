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

## Operations features (added after design review of a reference screenshot set)
Clean-room: reproduce the concepts, not any other product's name, code, copy or assets.
Sidebar grows into groups: **Network** (Map, Racks, Floor plans, Domains, IP addresses, Exposure, Models),
**Monitoring** (Services, Health, Backups, Power, Updates, Configs, Alerts, Logs), Docs, Settings.
Each is a page behind the same auth; every page has empty, loading and error states and works in all themes.
- **Map detail drawer**: click a node, right-hand drawer with name, model, IP, up/down and "seen Ns ago",
  actions (open device page, add cable), management link, live **front panel**, details grid
  (kind, mgmt IP, OS, serial, MAC, seen by, first/last seen) and a connections list. Map header strip:
  "scanned Ns ago", up/down counts, link count, find box, view toggles, Add menu, Scan now.
  "Recent changes" feed at the bottom (new device, went down, warranty ending, IP changed).
- **Port mapping (core feature)**: a device model catalog (built-in YAML hint files for common switches,
  routers, APs, patch panels, NAS and servers, plus a user-editable layout editor) draws the real
  front panel: port count and numbering, SFP/10G cages, PoE marks, state colours (device known,
  up but unidentified, no link). Per-port table: state, speed, PoE watts, VLAN, connected-to.
  Sources, merged and labelled by origin on each row: LLDP/CDP, MAC address table, ARP,
  SNMP v2c/v3 polling (optional, read-only, credentials stored encrypted), and manual cabling.
  Click a port to see what is plugged in; drag from port to port to cable (also across patch panels,
  tracing the full path); cables sync to Map links; bonds/LAGs shown as one link with members.
- **Racks and floor plans**: rack elevation with U positions, power per rack, floor plan upload with
  pinned devices. **IP addresses**: subnet and VLAN tables, used/free, conflict detection, DHCP leases
  import. **Domains and Exposure**: domain list with DNS records and expiry, which services are
  reachable from outside (tunnel hostnames, port forwards), flagged when unintended.
- **Services page**: every check as a row (status, device, service, check target, last result with
  latency, uptime 24h/7d/30d, 24-bar history strip), filter, "only down". **Health page**: grouped by
  device: certificate expiry, storage pools (last scrub, % used), PSUs, sensors (temps, fans),
  disks (SMART, endurance), containers with failing health checks; states ok / needs a look / degraded;
  "Problems only" toggle. **Backups, Power, Updates, Configs, Logs, Media**: each a simple table-first page
  (last backup per device and age, UPS load and runtime, pending updates, config snapshots with diff,
  syslog/journal tail, photos and manuals per device). Build the data model and a manual-entry UI first;
  automatic collectors come as optional plugins.
- **Alerts for down services (optional, off by default)**: `ALERTS_ENABLED=false` in `.env` and a toggle in
  Settings. When on: a check that fails N times in a row opens an alert; **one message per root cause**
  (if the gateway or switch is down, children are folded under it); recovery message; cooldown and
  quiet hours; rules ("everything", per zone, per tag, per service, custom) and **targets**: webhook,
  Discord, Slack, Telegram, ntfy, Gotify, SMTP email, plus a built-in log target. "Send test" button,
  history table with state, opened, root cause, duration, alert count, message queue status.
  Alerts page also shows how alerts work in a collapsible help block. Rules and targets are editable in
  the UI and exportable as YAML. Secrets are never echoed. Alert delivery failures are retried with backoff.

## Alerts are per service (overrides the global wording in "Operations features")
Alerts are opt-in **per service check**, never global. Each check has an "Alert me" switch, off by default;
a check without it never sends anything. `ALERTS_ENABLED` is only the master kill switch for the sender
(default true once at least one target exists); nothing is alerted until a service is switched on.
- Switch lives on the check row (Services page, node panel) and in the check editor, plus bulk
  enable/disable for a selection, a zone or a tag.
- Per-service settings: failure threshold N, recovery message on/off, cooldown, quiet hours,
  and which targets receive it (default: all enabled targets).
- Root-cause folding only considers services that have alerts on: a down gateway with alerts on
  folds its alerting children under one message; children without the switch stay silent.
- Alerts page lists only alerting services, with a "services with alerts: n of m" summary and a link to
  enable more. "Send test" per target and per service. Rules are optional extras, not required.

## Node agent (remote client for VPS and other outside hosts)
A small Node.js client that runs on a host outside the homelab (e.g. a VPS) and reports to the main
Gridhaven instance in the homelab. Package name `gridhaven-agent`, lives in `agent/` of this repo.
- **Transport**: outbound HTTPS only, from the agent to the main station's public URL (usually the
  Cloudflare Tunnel hostname). No inbound ports on the VPS, no VPN needed. `GRIDHAVEN_URL` and
  `GRIDHAVEN_AGENT_TOKEN` come from an env file (`/etc/gridhaven-agent.env` or `.env`); TLS verified by default.
- **Enrolment**: Settings > Agents > "Add agent" creates a token (secret shown once, only a hash stored),
  with name, optional zone and tags, and prints the one-line install command and a ready env file.
  Tokens are revocable, scoped to `agent:report` only (cannot read or change the canvas), rate limited.
- **Reports** (default every 30 s, configurable): heartbeat and agent version, hostname, OS, kernel, uptime,
  CPU load and %, memory, swap, per-mount disk use, network throughput and public IP, top processes (opt-in),
  Docker containers and their health (opt-in, via the socket, read-only), systemd unit states (opt-in list),
  pending package updates, TLS certificate expiry for configured hostnames, and **service checks run
  from the VPS** (TCP, HTTP status/keyword) that appear as normal checks on the main station.
- **Server side**: `POST /api/agent/report` and `POST /api/agent/enroll`, an Agents settings page
  (list, last seen, version, rotate/revoke), the VPS appears as a node on the Map (auto-created, in an
  "External" zone, with a cloud/VPS icon) and on Services and Health pages; no report within 3 intervals
  means the node goes down. Metrics history kept with retention (default 30 days). Per-service alerts
  work for agent-reported checks exactly like local ones.
- **Reliability**: offline buffer (bounded, on disk) with backoff and replay, clock-skew tolerance,
  graceful shutdown, self-reports its own errors, auto-reconnect. Zero runtime dependencies beyond Node 22
  built-ins; TypeScript, compiled to a single file. Runs as an unprivileged user.
- **Install options**: `npx gridhaven-agent` for a quick try, a `curl | sh` installer that creates the user,
  installs a hardened systemd unit (NoNewPrivileges, ProtectSystem, read-only except its state dir),
  a Docker image `ghcr.io/<owner>/gridhaven-agent` with a compose snippet, and `gridhaven-agent doctor`
  that checks URL, token, clock and connectivity. Docs in `docs/agent.md`. Tests: vitest for the agent,
  pytest for the endpoints, and an end-to-end test that starts the server and an agent together.

## Node agent: fleet of many hosts (10 VPS now, built for 100)
One agent build, many hosts. Everything above applies per host; in addition:
- **Enrolment keys**: Settings > Agents > "Enrolment key" creates a reusable key (name, expiry, max uses,
  default zone and tags). Each host enrols with it on first start and receives its **own** agent token
  (stored in the agent's state dir, hash-only on the server), so one stolen host never exposes the others
  and a single host can be revoked alone. Single-use per-host tokens stay available.
- **Stable identity**: each agent has a generated agent id plus `AGENT_NAME` (defaults to hostname), shown
  as the node name; duplicate names get a suffix; renaming is in the UI. Re-installing on the same host with
  the same state dir keeps its node; cloned VM images (same id) are detected and re-enrolled.
- **Fleet page** (Monitoring > Fleet): one table of all agents, sortable and filterable by zone, tag,
  provider/region, status: name, status, last seen, load, CPU %, RAM %, disk %, uptime, containers up/total,
  pending updates, cert days left, agent version. 24 h sparklines per row, group headers, "only problems",
  summary counters (n online, n offline, n need updates, n outdated agents). Click a row opens the node drawer.
- **Install**: the Add-agent dialog generates a one-liner with a `--name` placeholder so the same command is
  pasted on every VPS (`... | sh -s -- --name vps-fra-1 --tags prod,hetzner`); optional Ansible snippet and
  a generated bulk script for a list of hostnames over SSH (printed, never executed by the server).
- **Updates**: the server announces the latest agent version; agents show "outdated" and can self-update
  (opt-in, checksum verified) or be updated by the installer; staged rollout flag to avoid all hosts restarting at once.
- **Scale and load**: report payloads small and gzip, jittered intervals so 100 agents do not hit the server
  in the same second, server writes batched, metrics downsampled (30 s for 48 h, 5 min for 30 d),
  per-agent rate limit and a global ingest cap; load test with 100 simulated agents in CI.
- **Map**: agent nodes group into zones per provider or tag, collapsible so ten VPS do not clutter the canvas,
  and appear with the tidy auto-layout. Per-service alerts and Services/Health pages cover all agents.

## Hardware catalog: specs and common homelab models
The device model catalog (front panels, ports) also carries **hardware specs**, and a device keeps its own
installed specs next to the model's.
- **Model spec fields**: vendor, family, model, form factor (Tiny/Micro/1U/desktop), release year, CPU options
  (name, cores, threads, base/boost GHz, TDP), RAM (type, slots, max GB, speed), storage bays
  (M.2 NVMe/SATA slots, 2.5" bays, PCIe), NICs (count, speed, chipset), video, USB, power adapter/PSU watts,
  vPro/AMT, dimensions, links to vendor spec page. Fields not known stay empty.
- **Device installed specs** (editable, shown in the drawer and device page): CPU model, cores/threads, RAM
  installed and slots free, storage list (device, type, size, health), NICs with MAC. Filled automatically
  where a source exists (node agent, Proxmox import, SNMP) and by hand otherwise, with the source shown.
  Fleet-wide totals (cores, RAM, storage) on a Hardware summary and a sortable Hardware table with CSV export.
- **Seed catalog, servers** (one YAML file per family under `catalog/models/`):
  Lenovo ThinkCentre Tiny/Micro: M700, M710q, M715q, M720q, M725q, M73, M75q-1, M75q-2, M90q Gen 1,
  M90q Gen 2, M90q Gen 3, M910q, M920q, M920x. Dell OptiPlex Micro: 3050, 3060, 3070, 3080, 5050, 5060, 5070,
  5080, 7050, 7060, 7070, 7080, 7090, 7010, 7020. Also add HP EliteDesk/ProDesk Mini 400/600/800 G3 to G6 and
  Intel NUC 7 to 13 as a bonus once the above are in.
- **Seed catalog, switches**: Netgear: GS105, GS108, GS108E, GS110EMX, GS116E, GS305, GS308E, GS308EP, GS316EP,
  GS324TP, GS724T, GS748T, XS505M, XS508M, XS708E, XS712T, MS108EUP, MS510TX, MS510TXPP, MS510TXUP.
  Plus TP-Link TL-SG105E to TL-SG3428, Ubiquiti USW Lite/Pro/Aggregation, MikroTik CRS305/CRS309/CRS326,
  Zyxel GS1200 series as a bonus. Each with the real front panel (port count, SFP/SFP+ cages, PoE ports and budget).
- **Accuracy rule**: specs must come from the vendor's own spec pages (Lenovo PSREF, Dell support specs,
  Netgear datasheets) fetched with the web tools, with the `source` URL and `verified: true`. Anything that
  could not be confirmed is `verified: false` and left empty rather than guessed. A catalog validation test
  fails on missing source for verified entries, and CI lints the YAML schema.
- **UI**: model picker with search and filters (vendor, family, form factor, RAM max, 2.5" bay, 2.5G NIC),
  spec card on the model page, "Add device from model" prefilling everything, and a model comparison view
  (two to four models side by side).
