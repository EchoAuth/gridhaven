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
