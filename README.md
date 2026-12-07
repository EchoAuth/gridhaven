# Gridhaven

Gridhaven is a self-hosted network canvas. You draw your devices, links and zones on one board,
attach live status checks and write documentation for each device next to it. It runs as a single
container or a single systemd service with a SQLite file for storage, and it is released under the
MIT licence.

The node agent that reports metrics to the main station lives in [`agent/`](agent/); see [docs/agent.md](docs/agent.md).

## Screenshots

![The demo canvas in the dark theme: a core switch, a Proxmox host with VMs, and a VLAN zone](docs/screenshots/canvas-dark.png)

| Docs | Settings | Light theme | Mobile |
| --- | --- | --- | --- |
| ![A documentation page with wiki links](docs/screenshots/docs-dark.png) | ![The settings page](docs/screenshots/settings-dark.png) | ![The demo canvas in the light theme](docs/screenshots/canvas-light.png) | ![The canvas at 390 px wide](docs/screenshots/mobile-dark.png) |

### Themes

Exports use the active theme: canvas colour, background pattern, faceplates, links and zones.

| Theme | Theme |
| --- | --- |
| Graphite | Paper |
| ![The demo canvas in the Graphite theme: dark neutral grey](docs/screenshots/theme-graphite.png) | ![The demo canvas in the Paper theme: warm off-white](docs/screenshots/theme-paper.png) |
| Blueprint | Phosphor |
| ![The demo canvas in the Blueprint theme: deep blue with a grid](docs/screenshots/theme-blueprint.png) | ![The demo canvas in the Phosphor theme: green on near-black](docs/screenshots/theme-phosphor.png) |
| Dusk | Slate contrast |
| ![The demo canvas in the Dusk theme: muted dark slate](docs/screenshots/theme-dusk.png) | ![The demo canvas in the Slate contrast theme: high-contrast slate](docs/screenshots/theme-slate-contrast.png) |
| Ink |  |
| ![The demo canvas in the Ink theme: black on light grey](docs/screenshots/theme-ink.png) |  |

## Every page

Every sidebar page on the demo seed, one theme per link. The demo seed has no racks, floor plans, media, alert rules or import preview, so those five pages (Racks, Floor plans, Media, Alerts, Import) show their empty states. Regenerate with `make screenshots-pages`.

| Page | Graphite | Mobile | Other themes |
| --- | --- | --- | --- |
| **Map** | | | |
| Canvas | <img src="docs/screenshots/pages/graphite/canvas.jpg" alt="The Canvas page in the Graphite theme" width="360"> | <img src="docs/screenshots/pages/mobile/canvas.jpg" alt="The Canvas page at 390 px wide in the Graphite theme" width="120"> | [Paper](docs/screenshots/pages/paper/canvas.jpg), [Blueprint](docs/screenshots/pages/blueprint/canvas.jpg), [Phosphor](docs/screenshots/pages/phosphor/canvas.jpg), [Dusk](docs/screenshots/pages/dusk/canvas.jpg), [Slate contrast](docs/screenshots/pages/slate-contrast/canvas.jpg), [Ink](docs/screenshots/pages/ink/canvas.jpg) |
| Racks | <img src="docs/screenshots/pages/graphite/racks.jpg" alt="The Racks page in the Graphite theme: empty state, no racks on the demo seed" width="360"> | <img src="docs/screenshots/pages/mobile/racks.jpg" alt="The Racks page at 390 px wide in the Graphite theme" width="120"> | [Paper](docs/screenshots/pages/paper/racks.jpg), [Blueprint](docs/screenshots/pages/blueprint/racks.jpg), [Phosphor](docs/screenshots/pages/phosphor/racks.jpg), [Dusk](docs/screenshots/pages/dusk/racks.jpg), [Slate contrast](docs/screenshots/pages/slate-contrast/racks.jpg), [Ink](docs/screenshots/pages/ink/racks.jpg) |
| Floor plans | <img src="docs/screenshots/pages/graphite/floor-plans.jpg" alt="The Floor plans page in the Graphite theme" width="360"> | <img src="docs/screenshots/pages/mobile/floor-plans.jpg" alt="The Floor plans page at 390 px wide in the Graphite theme" width="120"> | [Paper](docs/screenshots/pages/paper/floor-plans.jpg), [Blueprint](docs/screenshots/pages/blueprint/floor-plans.jpg), [Phosphor](docs/screenshots/pages/phosphor/floor-plans.jpg), [Dusk](docs/screenshots/pages/dusk/floor-plans.jpg), [Slate contrast](docs/screenshots/pages/slate-contrast/floor-plans.jpg), [Ink](docs/screenshots/pages/ink/floor-plans.jpg) |
| **Monitor** | | | |
| Services | <img src="docs/screenshots/pages/graphite/services.jpg" alt="The Services page in the Graphite theme" width="360"> | <img src="docs/screenshots/pages/mobile/services.jpg" alt="The Services page at 390 px wide in the Graphite theme" width="120"> | [Paper](docs/screenshots/pages/paper/services.jpg), [Blueprint](docs/screenshots/pages/blueprint/services.jpg), [Phosphor](docs/screenshots/pages/phosphor/services.jpg), [Dusk](docs/screenshots/pages/dusk/services.jpg), [Slate contrast](docs/screenshots/pages/slate-contrast/services.jpg), [Ink](docs/screenshots/pages/ink/services.jpg) |
| Health | <img src="docs/screenshots/pages/graphite/health.jpg" alt="The Health page in the Graphite theme" width="360"> | <img src="docs/screenshots/pages/mobile/health.jpg" alt="The Health page at 390 px wide in the Graphite theme" width="120"> | [Paper](docs/screenshots/pages/paper/health.jpg), [Blueprint](docs/screenshots/pages/blueprint/health.jpg), [Phosphor](docs/screenshots/pages/phosphor/health.jpg), [Dusk](docs/screenshots/pages/dusk/health.jpg), [Slate contrast](docs/screenshots/pages/slate-contrast/health.jpg), [Ink](docs/screenshots/pages/ink/health.jpg) |
| Alerts | <img src="docs/screenshots/pages/graphite/alerts.jpg" alt="The Alerts page in the Graphite theme" width="360"> | <img src="docs/screenshots/pages/mobile/alerts.jpg" alt="The Alerts page at 390 px wide in the Graphite theme" width="120"> | [Paper](docs/screenshots/pages/paper/alerts.jpg), [Blueprint](docs/screenshots/pages/blueprint/alerts.jpg), [Phosphor](docs/screenshots/pages/phosphor/alerts.jpg), [Dusk](docs/screenshots/pages/dusk/alerts.jpg), [Slate contrast](docs/screenshots/pages/slate-contrast/alerts.jpg), [Ink](docs/screenshots/pages/ink/alerts.jpg) |
| Logs | <img src="docs/screenshots/pages/graphite/logs.jpg" alt="The Logs page in the Graphite theme" width="360"> | <img src="docs/screenshots/pages/mobile/logs.jpg" alt="The Logs page at 390 px wide in the Graphite theme" width="120"> | [Paper](docs/screenshots/pages/paper/logs.jpg), [Blueprint](docs/screenshots/pages/blueprint/logs.jpg), [Phosphor](docs/screenshots/pages/phosphor/logs.jpg), [Dusk](docs/screenshots/pages/dusk/logs.jpg), [Slate contrast](docs/screenshots/pages/slate-contrast/logs.jpg), [Ink](docs/screenshots/pages/ink/logs.jpg) |
| **Inventory** | | | |
| Models | <img src="docs/screenshots/pages/graphite/models.jpg" alt="The Models page in the Graphite theme" width="360"> | <img src="docs/screenshots/pages/mobile/models.jpg" alt="The Models page at 390 px wide in the Graphite theme" width="120"> | [Paper](docs/screenshots/pages/paper/models.jpg), [Blueprint](docs/screenshots/pages/blueprint/models.jpg), [Phosphor](docs/screenshots/pages/phosphor/models.jpg), [Dusk](docs/screenshots/pages/dusk/models.jpg), [Slate contrast](docs/screenshots/pages/slate-contrast/models.jpg), [Ink](docs/screenshots/pages/ink/models.jpg) |
| Backups | <img src="docs/screenshots/pages/graphite/backups.jpg" alt="The Backups page in the Graphite theme" width="360"> | <img src="docs/screenshots/pages/mobile/backups.jpg" alt="The Backups page at 390 px wide in the Graphite theme" width="120"> | [Paper](docs/screenshots/pages/paper/backups.jpg), [Blueprint](docs/screenshots/pages/blueprint/backups.jpg), [Phosphor](docs/screenshots/pages/phosphor/backups.jpg), [Dusk](docs/screenshots/pages/dusk/backups.jpg), [Slate contrast](docs/screenshots/pages/slate-contrast/backups.jpg), [Ink](docs/screenshots/pages/ink/backups.jpg) |
| Power | <img src="docs/screenshots/pages/graphite/power.jpg" alt="The Power page in the Graphite theme" width="360"> | <img src="docs/screenshots/pages/mobile/power.jpg" alt="The Power page at 390 px wide in the Graphite theme" width="120"> | [Paper](docs/screenshots/pages/paper/power.jpg), [Blueprint](docs/screenshots/pages/blueprint/power.jpg), [Phosphor](docs/screenshots/pages/phosphor/power.jpg), [Dusk](docs/screenshots/pages/dusk/power.jpg), [Slate contrast](docs/screenshots/pages/slate-contrast/power.jpg), [Ink](docs/screenshots/pages/ink/power.jpg) |
| Updates | <img src="docs/screenshots/pages/graphite/updates.jpg" alt="The Updates page in the Graphite theme" width="360"> | <img src="docs/screenshots/pages/mobile/updates.jpg" alt="The Updates page at 390 px wide in the Graphite theme" width="120"> | [Paper](docs/screenshots/pages/paper/updates.jpg), [Blueprint](docs/screenshots/pages/blueprint/updates.jpg), [Phosphor](docs/screenshots/pages/phosphor/updates.jpg), [Dusk](docs/screenshots/pages/dusk/updates.jpg), [Slate contrast](docs/screenshots/pages/slate-contrast/updates.jpg), [Ink](docs/screenshots/pages/ink/updates.jpg) |
| Configs | <img src="docs/screenshots/pages/graphite/configs.jpg" alt="The Configs page in the Graphite theme" width="360"> | <img src="docs/screenshots/pages/mobile/configs.jpg" alt="The Configs page at 390 px wide in the Graphite theme" width="120"> | [Paper](docs/screenshots/pages/paper/configs.jpg), [Blueprint](docs/screenshots/pages/blueprint/configs.jpg), [Phosphor](docs/screenshots/pages/phosphor/configs.jpg), [Dusk](docs/screenshots/pages/dusk/configs.jpg), [Slate contrast](docs/screenshots/pages/slate-contrast/configs.jpg), [Ink](docs/screenshots/pages/ink/configs.jpg) |
| Media | <img src="docs/screenshots/pages/graphite/media.jpg" alt="The Media page in the Graphite theme" width="360"> | <img src="docs/screenshots/pages/mobile/media.jpg" alt="The Media page at 390 px wide in the Graphite theme" width="120"> | [Paper](docs/screenshots/pages/paper/media.jpg), [Blueprint](docs/screenshots/pages/blueprint/media.jpg), [Phosphor](docs/screenshots/pages/phosphor/media.jpg), [Dusk](docs/screenshots/pages/dusk/media.jpg), [Slate contrast](docs/screenshots/pages/slate-contrast/media.jpg), [Ink](docs/screenshots/pages/ink/media.jpg) |
| **Network** | | | |
| IP addresses | <img src="docs/screenshots/pages/graphite/ip.jpg" alt="The IP addresses page in the Graphite theme" width="360"> | <img src="docs/screenshots/pages/mobile/ip.jpg" alt="The IP addresses page at 390 px wide in the Graphite theme" width="120"> | [Paper](docs/screenshots/pages/paper/ip.jpg), [Blueprint](docs/screenshots/pages/blueprint/ip.jpg), [Phosphor](docs/screenshots/pages/phosphor/ip.jpg), [Dusk](docs/screenshots/pages/dusk/ip.jpg), [Slate contrast](docs/screenshots/pages/slate-contrast/ip.jpg), [Ink](docs/screenshots/pages/ink/ip.jpg) |
| Domains | <img src="docs/screenshots/pages/graphite/domains.jpg" alt="The Domains page in the Graphite theme" width="360"> | <img src="docs/screenshots/pages/mobile/domains.jpg" alt="The Domains page at 390 px wide in the Graphite theme" width="120"> | [Paper](docs/screenshots/pages/paper/domains.jpg), [Blueprint](docs/screenshots/pages/blueprint/domains.jpg), [Phosphor](docs/screenshots/pages/phosphor/domains.jpg), [Dusk](docs/screenshots/pages/dusk/domains.jpg), [Slate contrast](docs/screenshots/pages/slate-contrast/domains.jpg), [Ink](docs/screenshots/pages/ink/domains.jpg) |
| Exposure | <img src="docs/screenshots/pages/graphite/exposure.jpg" alt="The Exposure page in the Graphite theme" width="360"> | <img src="docs/screenshots/pages/mobile/exposure.jpg" alt="The Exposure page at 390 px wide in the Graphite theme" width="120"> | [Paper](docs/screenshots/pages/paper/exposure.jpg), [Blueprint](docs/screenshots/pages/blueprint/exposure.jpg), [Phosphor](docs/screenshots/pages/phosphor/exposure.jpg), [Dusk](docs/screenshots/pages/dusk/exposure.jpg), [Slate contrast](docs/screenshots/pages/slate-contrast/exposure.jpg), [Ink](docs/screenshots/pages/ink/exposure.jpg) |
| Discovery | <img src="docs/screenshots/pages/graphite/discovery.jpg" alt="The Discovery page in the Graphite theme" width="360"> | <img src="docs/screenshots/pages/mobile/discovery.jpg" alt="The Discovery page at 390 px wide in the Graphite theme" width="120"> | [Paper](docs/screenshots/pages/paper/discovery.jpg), [Blueprint](docs/screenshots/pages/blueprint/discovery.jpg), [Phosphor](docs/screenshots/pages/phosphor/discovery.jpg), [Dusk](docs/screenshots/pages/dusk/discovery.jpg), [Slate contrast](docs/screenshots/pages/slate-contrast/discovery.jpg), [Ink](docs/screenshots/pages/ink/discovery.jpg) |
| Import | <img src="docs/screenshots/pages/graphite/import.jpg" alt="The Import page in the Graphite theme" width="360"> | <img src="docs/screenshots/pages/mobile/import.jpg" alt="The Import page at 390 px wide in the Graphite theme" width="120"> | [Paper](docs/screenshots/pages/paper/import.jpg), [Blueprint](docs/screenshots/pages/blueprint/import.jpg), [Phosphor](docs/screenshots/pages/phosphor/import.jpg), [Dusk](docs/screenshots/pages/dusk/import.jpg), [Slate contrast](docs/screenshots/pages/slate-contrast/import.jpg), [Ink](docs/screenshots/pages/ink/import.jpg) |
| **Knowledge** | | | |
| Docs | <img src="docs/screenshots/pages/graphite/docs.jpg" alt="The Docs page in the Graphite theme" width="360"> | <img src="docs/screenshots/pages/mobile/docs.jpg" alt="The Docs page at 390 px wide in the Graphite theme" width="120"> | [Paper](docs/screenshots/pages/paper/docs.jpg), [Blueprint](docs/screenshots/pages/blueprint/docs.jpg), [Phosphor](docs/screenshots/pages/phosphor/docs.jpg), [Dusk](docs/screenshots/pages/dusk/docs.jpg), [Slate contrast](docs/screenshots/pages/slate-contrast/docs.jpg), [Ink](docs/screenshots/pages/ink/docs.jpg) |
| **System** | | | |
| Settings | <img src="docs/screenshots/pages/graphite/settings.jpg" alt="The Settings page in the Graphite theme" width="360"> | <img src="docs/screenshots/pages/mobile/settings.jpg" alt="The Settings page at 390 px wide in the Graphite theme" width="120"> | [Paper](docs/screenshots/pages/paper/settings.jpg), [Blueprint](docs/screenshots/pages/blueprint/settings.jpg), [Phosphor](docs/screenshots/pages/phosphor/settings.jpg), [Dusk](docs/screenshots/pages/dusk/settings.jpg), [Slate contrast](docs/screenshots/pages/slate-contrast/settings.jpg), [Ink](docs/screenshots/pages/ink/settings.jpg) |

## Features

Features are listed by sidebar group. Each page has a short guide in [docs/pages.md](docs/pages.md).

### Map

- **Canvas**: devices with faceplates, typed links and VLAN or zone groups; layouts are saved per canvas and export as an image.
  Zoom changes how much a card shows, and never its size: below 0.6 only the icon and status, from 0.6 to 1.2 the usual card, above 1.2 also the hostname and service ports. Image exports always use the usual card.
- **Racks**: front and rear elevations with used units and power draw against a budget.
- **Floor plans**: an image of a room with pins for devices and racks.

### Monitor

- **Services**: every check with its latest result, uptime and history; live checks (ping, TCP, HTTP) also show status on every node, and results are kept for a configurable number of days.
- **Health**: certificates, storage pools, power supplies, sensors, disks and containers, each rated ok, warn or degraded.
- **Alerts**: opt-in per service, with targets such as webhook, Discord, Slack, Telegram, ntfy, Gotify and SMTP. See [docs/alerts.md](docs/alerts.md).
- **Logs**: log lines per device, posted to the API, with severity filter and search.

### Inventory

- **Models**: a device catalog whose models draw real front panels; add custom models or import them from YAML.
- **Backups**: backup jobs per device, flagged when the last success is too old.
- **Power**: UPS state, load and runtime left.
- **Updates**: pending package updates per device, with security updates marked.
- **Configs**: config snapshots with a diff between any two.
- **Media**: photos and PDF manuals attached to devices.

### Network

- **IP addresses**: VLANs, subnets, DHCP leases and address conflicts.
- **Domains**: domains with expiry dates and DNS records.
- **Exposure**: what is reachable from outside, with flags for anything you did not intend.
- **Discovery**: scan a subnet and add the hosts it finds to a canvas.
- **Import**: add devices from a CSV or JSON file, or from a Proxmox server through Discovery.

### Knowledge

- **Docs**: pages with `[[wiki links]]` between pages and devices, and a revision history for every page.

### System

- **Settings**: theme, API tokens, the read-only share link and system information. Sign-in is by admin account.
- REST API with interactive reference at `/api/docs`.

Ports, cables, bonds and SNMP polling are covered in [docs/ports-and-cabling.md](docs/ports-and-cabling.md).
See [docs/pages.md](docs/pages.md) for every page, its data source and its route.

## Quick start

With Docker and Docker Compose:

```sh
git clone https://github.com/EchoAuth/gridhaven.git
cd gridhaven
cp .env.example .env
# set GRIDHAVEN_SECRET_KEY in .env, for example with: openssl rand -hex 32
docker compose up -d
```

Open `http://localhost:8080`. The first visit shows a setup form that creates the admin account.
`.env.example` turns on `GRIDHAVEN_SEED_DEMO`, so an empty database starts with a demo canvas.

## Install

### Proxmox LXC

Run on the Proxmox VE host as root. This creates a Debian container and installs Gridhaven in it:

```sh
bash scripts/proxmox-lxc.sh create --ctid 120 --hostname gridhaven --storage local-lvm \
  --bridge vmbr0 --ip dhcp --memory 1024 --disk 8 --yes
```

Upgrade an existing container:

```sh
bash scripts/proxmox-lxc.sh update --ctid 120
```

`bash scripts/proxmox-lxc.sh --help` lists every flag. `--tunnel-token` and `--port` are passed on to the installer.

### Debian or Ubuntu

```sh
sudo bash scripts/install.sh --port 8080
sudo bash scripts/install.sh update
```

The installer creates a virtualenv under `/opt/gridhaven`, writes `/etc/gridhaven/gridhaven.env` and
starts `gridhaven.service`. Run `bash scripts/install.sh --help` for the options.

## Configuration

Settings are environment variables. The main ones:

| Variable | Default | Description |
| --- | --- | --- |
| `GRIDHAVEN_SECRET_KEY` | none, required | Signs sessions. Generate with `openssl rand -hex 32`. |
| `GRIDHAVEN_PORT` | `8080` | HTTP port. |
| `GRIDHAVEN_DATA_DIR` | `./data` | Directory holding the SQLite database. |
| `GRIDHAVEN_SEED_DEMO` | `false` | Fill an empty database with a demo canvas. `.env.example` sets `true`. |
| `GRIDHAVEN_CHECKS_ENABLED` | `true` | Run the background check scheduler. |
| `GRIDHAVEN_CHECK_RETENTION_DAYS` | `14` | Days of check results to keep. |
| `GRIDHAVEN_OBSERVATION_TTL_HOURS` | `24` | Hours before LLDP, CDP, MAC, ARP and SNMP port observations expire. Manual entries never do. |
| `GRIDHAVEN_SESSION_DAYS` | `14` | Days a login session stays valid. |
| `GRIDHAVEN_COOKIE_SECURE` | `false` | Send the session cookie over HTTPS only. Set `true` behind HTTPS or a tunnel. |
| `CF_TUNNEL_TOKEN` | empty | Cloudflare tunnel token. |
| `COMPOSE_PROFILES` | empty | Set to `tunnel` to start cloudflared with Compose. |

The full list, including installer variables and backups, is in [docs/configuration.md](docs/configuration.md).

## Cloudflare Tunnel

To publish Gridhaven without opening a port, set `CF_TUNNEL_TOKEN` in `.env` and
`COMPOSE_PROFILES=tunnel`, then run `docker compose up -d`. On a Debian host, or in an LXC, re-run
the installer with `--tunnel-token` to add `cloudflared.service`. Settings shows the tunnel state;
the token itself is never displayed or returned by the API. Set `GRIDHAVEN_COOKIE_SECURE=true`
when serving over HTTPS. Details are in [docs/cloudflare-tunnel.md](docs/cloudflare-tunnel.md).

## Node agent

The agent reports a host's CPU, memory, disk and network to Gridhaven. Create it under Settings,
Agents, then pick one of three ways to run it:

```sh
# 1. systemd host: the one-liner from the Add agent dialog
curl -fsSL https://gridhaven.example/agent/install.sh | sh -s -- --url https://gridhaven.example --token gha_... --name vps-1

# 2. Node 22, no install
npx gridhaven-agent --url https://gridhaven.example --token gha_... --name vps-1

# 3. Docker: copy examples/agent.env.example to agent.env, then
docker compose -f examples/agent-compose.yml up -d
```

Options, the Docker mounts, enrolment keys and troubleshooting are in [docs/agent.md](docs/agent.md).

## API and tokens

The interactive reference is served at `/api/docs`; see also [docs/api.md](docs/api.md).

Create a token under `POST /api/tokens` (signed in as admin; the secret is shown once), then send it as a Bearer header:

```sh
curl -H "Authorization: Bearer gh_..." http://localhost:8080/api/canvases
```

A read-only share link (`POST /api/share`) works the same way with `X-Share-Key` or `?share=`. Locked out? Run `gridhaven reset-admin --password-stdin`.

## Development

- `make install` - install backend (editable, with dev extras) and frontend dependencies
- `make lint` - ruff and eslint, plus the TypeScript typecheck
- `make test` - pytest and vitest
- `make build` - build the frontend into `frontend/dist`
- `make dev-backend` - run the API on port 8080 with reload
- `make dev-frontend` - run the Vite dev server (proxies `/api` to port 8080)
- `make test-scripts` - shellcheck and run the installer tests
- `python3 scripts/check-links.py` - check relative links and anchors in the Markdown docs
- `make screenshots` - rebuild the frontend and regenerate `docs/screenshots/` from a throwaway demo
  instance (needs Chromium; set `CHROMIUM_PATH` if it is not `/usr/bin/chromium`, and `PYTHON` to an
  interpreter with the backend installed if there is no `.venv` in the repo)

## CI

Workflows live in `.github/workflows/`: `ci.yml` runs lint, tests and the Docker smoke test on every push,
and tags (`v*`) publish the release tarball and the container images to GHCR.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Use Conventional Commits for pull request titles.

Guides in `docs/`:

- [docs/pages.md](docs/pages.md): every page, its data and its route.
- [docs/ports-and-cabling.md](docs/ports-and-cabling.md): models, ports, cables, bonds, ingest and SNMP.
- [docs/alerts.md](docs/alerts.md): targets, rules, quiet hours and the outbox.

## License

MIT. See [LICENSE](LICENSE).

## Support

Gridhaven is free and MIT licensed. If it saves you time, you can support its development on [Ko-fi](https://ko-fi.com/echoauth).
