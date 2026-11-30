# Docs: tunnel, configuration, API, contributing (23)

## Goal
Write the operator and contributor docs. No app code changes. Add one pytest that stops the docs
drifting from the code. Docs are original prose. Do not copy homelable wording.

## Files
- `docs/cloudflare-tunnel.md` (new)
- `docs/configuration.md` (new)
- `docs/api.md` (new)
- `CONTRIBUTING.md` (new, repo root)
- `backend/tests/test_docs_consistency.py` (new)
- `.env.example`: add a commented `GRIDHAVEN_TUNNEL_TIMEOUT_S=2.0` line (the only allowed non-doc change)

## docs/cloudflare-tunnel.md
1. What it gives you: a public HTTPS hostname, no open inbound ports.
2. Create the tunnel: Cloudflare Zero Trust dashboard > Networks > Tunnels > Create > Cloudflared,
   then copy the token. Never commit the token.
3. Public hostname: subdomain + domain, service type `HTTP`, URL `app:8080` for Docker (the compose
   service name) or `localhost:8080` for LXC/bare metal (use `GRIDHAVEN_PORT` if you changed it).
4. Docker: set `CF_TUNNEL_TOKEN=...` and `COMPOSE_PROFILES=tunnel` in `.env`, then `docker compose up -d`.
   Set `GRIDHAVEN_TUNNEL_METRICS_URL=http://cloudflared:2000` (compose runs `--metrics 0.0.0.0:2000`).
5. LXC/bare metal: rerun `scripts/install.sh --tunnel-token <T>` (or `CF_TUNNEL_TOKEN=<T>`). The installer
   adds `cloudflared.service` with metrics on `127.0.0.1:20241`. Set
   `GRIDHAVEN_TUNNEL_METRICS_URL=http://127.0.0.1:20241`. For Proxmox, run the same inside the container
   or rerun `scripts/proxmox-lxc.sh update`. Check the flags in the script before you document them.
6. Set `GRIDHAVEN_COOKIE_SECURE=true` once the app is served over HTTPS.
7. Verify: the Settings > Tunnel card shows connected. The token is never shown.
8. Troubleshooting: card shows "not configured" (metrics URL empty), "unreachable" (wrong URL or
   cloudflared down: `docker compose logs cloudflared` / `journalctl -u cloudflared`), 502 at the
   hostname (wrong service URL in step 3). Before writing them, check the real state labels in
   `backend/gridhaven/tunnel.py`.

## docs/configuration.md
- One Markdown table: `Variable | Default | Description`. Include every field of
  `backend/gridhaven/config.py::Settings` as its env name (`GRIDHAVEN_<FIELD_UPPER>`, plus
  `CF_TUNNEL_TOKEN`), and also `COMPOSE_PROFILES`, `GRIDHAVEN_IMAGE_OWNER` and `GRIDHAVEN_VERSION` (compose).
- A second table for installer-only variables: `GRIDHAVEN_TARBALL`, `GRIDHAVEN_PREFIX`, `GRIDHAVEN_PYTHON`,
  `GRIDHAVEN_OS_RELEASE`, plus the matching `install.sh` flags (read `scripts/install.sh` usage text).
- Sections: where `.env` lives (Docker: repo root; installer: check `ETC_DIR` in install.sh), data dir and
  backups (copy `gridhaven.db` while stopped), and the CLI (`gridhaven migrate`, `seed-demo`, `reset-admin`).

## docs/api.md
- Interactive docs at `/api/docs`, schema at `/api/openapi.json`.
- Auth: session cookie (UI login), `Authorization: Bearer <token>` from Settings > API tokens (the secret
  is shown once), and read-only share key via `X-Share-Key` header or `?share=` query (GET only).
  Public routes: health, meta, auth.
- One section per OpenAPI tag. Each section has a list of `METHOD /api/path` lines with one-line
  descriptions. Use FastAPI path templates exactly (e.g. `/api/nodes/{node_id}`).
- Five curl examples: health, list canvases with a Bearer token, create a node, run a check now, import dry run.
- SSE: `GET /api/events`, event names and payload shape (read `api/events.py`).
- Errors: JSON `{"detail": ...}`, plus 401, 403 (share key on a write), 404, 409 (page revision conflict), 422.

## CONTRIBUTING.md
Prerequisites (Python 3.12, Node 20+, shellcheck), `make install`, `make dev-backend` + `make dev-frontend`,
`make lint test build`, `make shellcheck`. Repo layout and Alembic migrations (`alembic revision
--autogenerate` from `backend/`). Conventional Commits titles. CI definitions live in `ci/workflows/`
(see the README). UI changes must use the design tokens: no new colours outside the tokens, keep the
4/8 px spacing, no emoji icons. Note that the PR should include tests. MIT licence.

## test_docs_consistency.py
- `test_configuration_lists_every_setting`: for each `Settings.model_fields` item, the env name (alias if
  set, otherwise `GRIDHAVEN_` + upper name) appears in `docs/configuration.md`.
- `test_env_example_vars_documented`: every `NAME=` key in `.env.example` (commented ones included)
  appears in `docs/configuration.md`.
- `test_api_doc_lists_every_route`: build the app with the test settings fixture. Each path in
  `app.openapi()["paths"]` appears in `docs/api.md`.
- `test_docs_exist_and_no_placeholders`: the 4 files exist and are not empty, and none contains `TODO`,
  `lorem` or `TBD`.
- Find the files by walking up from `__file__` to the repo root.

## Acceptance
1. `make lint test build` is green and the new tests pass.
2. Each Markdown file has exactly one H1. Every relative link resolves to a file that exists.
3. Nothing in docs mentions `.github/workflows` or token scopes.
4. No real tokens or secrets: use placeholders like `<your-tunnel-token>`.
