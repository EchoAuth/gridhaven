# Gridhaven

Gridhaven is a self-hosted network canvas. You draw your devices, links and zones on one board,
attach live status checks and write documentation for each device next to it. It runs as a single
container or a single systemd service with a SQLite file for storage, and it is released under the
MIT licence.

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

## Features

- Canvas of devices with faceplates, typed links and VLAN or zone groups; layouts are saved per canvas and export as an image.
- Zoom changes how much a card shows, and never its size: below 0.6 only the icon and status, from 0.6 to 1.2 the usual card, above 1.2 also the hostname and service ports. Image exports always use the usual card.
- Live checks (ping, TCP, HTTP) with status on every node; results are kept for a configurable number of days.
- Discovery: scan a subnet and add the hosts it finds to a canvas.
- Imports from files and from a Proxmox server.
- Docs with `[[wiki links]]` between pages and devices, and a revision history for every page.
- Admin sign-in, API tokens, and a read-only share link.
- REST API with interactive reference at `/api/docs`.

## Quick start

With Docker and Docker Compose:

```sh
git clone https://github.com/gridhaven/gridhaven.git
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
- `make screenshots` - rebuild the frontend and regenerate `docs/screenshots/` from a throwaway demo
  instance (needs Chromium; set `CHROMIUM_PATH` if it is not `/usr/bin/chromium`, and `PYTHON` to an
  interpreter with the backend installed if there is no `.venv` in the repo)

## CI

Workflow definitions live in `ci/workflows/` and are copied to `.github/workflows/` on release.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Use Conventional Commits for pull request titles.

## License

MIT. See [LICENSE](LICENSE).
