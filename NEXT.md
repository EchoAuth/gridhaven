# Docker image, compose and GHCR publish (20)

## Goal
Fresh clone, `cp .env.example .env`, `docker compose up -d` serves the working app (frontend built
into the image, served by FastAPI) on :8080 with the seeded demo canvas. Non-root, healthcheck,
`data` volume, amd64+arm64, optional `cloudflared` under profile `tunnel`. No UI work in this milestone.

## Files
- `Dockerfile` (repo root, multi-stage):
  1. `frontend` stage: `node:22-bookworm-slim`, `WORKDIR /src/frontend`, copy `package.json` +
     `package-lock.json`, `npm ci`, copy rest of `frontend/`, `npm run build`.
  2. `runtime` stage: `python:3.12-slim-bookworm`. `apt-get install --no-install-recommends
     iputils-ping nmap curl` (ping/nmap are used by checks and scanner; curl is NOT required, prefer
     a Python healthcheck, so leave curl out). `pip install --no-cache-dir ./backend` (non-editable;
     copy `backend/pyproject.toml` + `backend/gridhaven` first). Copy `/src/frontend/dist` to `/app/static`.
  - Create user `gridhaven` uid/gid 10001, `/data` owned by it, `USER gridhaven`.
  - ENV: `GRIDHAVEN_DATA_DIR=/data`, `GRIDHAVEN_STATIC_DIR=/app/static`, `GRIDHAVEN_PORT=8080`,
    `PYTHONDONTWRITEBYTECODE=1`, `PYTHONUNBUFFERED=1`. `VOLUME /data`, `EXPOSE 8080`.
  - `HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD python -c
    "import urllib.request,os;urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\"GRIDHAVEN_PORT\",\"8080\")}/api/health',timeout=4)"`
  - `CMD` via `sh -c 'exec uvicorn gridhaven.main:create_app --factory --host 0.0.0.0 --port "${GRIDHAVEN_PORT:-8080}" --proxy-headers --forwarded-allow-ips="*"'`.
  - OCI labels: `org.opencontainers.image.source`, `.licenses=MIT`, `.title=gridhaven`.
  - ICMP ping as non-root: `iputils-ping` on Debian relies on `net.ipv4.ping_group_range`; set it in
    compose via `sysctls` (below). Do not run as root, do not add setcap hacks.
- `.dockerignore`: `**/node_modules`, `frontend/dist`, `**/__pycache__`, `**/.pytest_cache`,
  `**/.ruff_cache`, `**/*.egg-info`, `backend/data`, `data`, `.env`, `.git`, `graphify-out`, `.taste-skill`.
- `docker-compose.yml`:
  - service `app`: `build: .`, `image: ghcr.io/${GRIDHAVEN_IMAGE_OWNER:-gridhaven}/gridhaven:${GRIDHAVEN_VERSION:-latest}`,
    `env_file: .env`, `environment: GRIDHAVEN_DATA_DIR: /data` (overrides `./data` from .env),
    `ports: "${GRIDHAVEN_PORT:-8080}:${GRIDHAVEN_PORT:-8080}"`, `volumes: data:/data`,
    `sysctls: net.ipv4.ping_group_range: "0 2147483647"`, `restart: unless-stopped`.
  - service `cloudflared`: `image: cloudflare/cloudflared:latest`, `profiles: [tunnel]`,
    `command: tunnel --no-autoupdate --metrics 0.0.0.0:2000 run`, `environment: TUNNEL_TOKEN: ${CF_TUNNEL_TOKEN}`,
    `depends_on: app (condition: service_healthy)`, `restart: unless-stopped`. No ports published.
  - top-level `volumes: data: {}`.
- `.env.example`: add comments: `# Docker: set COMPOSE_PROFILES=tunnel together with CF_TUNNEL_TOKEN`,
  add `COMPOSE_PROFILES=` line, set `GRIDHAVEN_TUNNEL_METRICS_URL=http://cloudflared:2000` hint stays a
  comment (empty value is fine). Keep `GRIDHAVEN_SEED_DEMO=true`. Keep the `GRIDHAVEN_SECRET_KEY` line
  but add comment `# generate: openssl rand -hex 32`.
- `ci/workflows/docker.yml` (NOT under `.github/`): on `push` tags `v*` and `workflow_dispatch`;
  permissions `contents: read, packages: write`; steps: checkout, `docker/setup-qemu-action@v3`,
  `docker/setup-buildx-action@v3`, `docker/login-action@v3` to `ghcr.io` with `GITHUB_TOKEN`,
  `docker/metadata-action@v5` (image `ghcr.io/${{ github.repository_owner }}/gridhaven`, tags: semver
  `{{version}}`, `{{major}}.{{minor}}`, `latest`), `docker/build-push-action@v6` with
  `platforms: linux/amd64,linux/arm64`, `push: true`, GHA cache.
- `ci/workflows/ci.yml`: add job `docker` (needs backend+frontend) that runs
  `docker build -t gridhaven:ci .` then starts it with `-e GRIDHAVEN_SECRET_KEY=ci -e GRIDHAVEN_SEED_DEMO=true`
  and polls `curl -fsS localhost:8080/api/health` up to 30 s; fails otherwise.
- `Makefile`: targets `docker-build` (`docker build -t gridhaven:dev .`) and `docker-up`
  (`docker compose up -d --build`); add to `.PHONY`.

## Do not change
Backend/frontend source, except if the image proves `static_dir` or SPA fallback is broken (then fix
minimally in `backend/gridhaven/main.py` with a pytest).

## Acceptance criteria
1. `docker build -t gridhaven:test .` succeeds; `docker image inspect` shows `User` = `gridhaven`
   (or `10001`) and a Healthcheck.
2. `docker run -d -p 8080:8080 -e GRIDHAVEN_SECRET_KEY=x -e GRIDHAVEN_SEED_DEMO=true gridhaven:test`:
   within 30 s `curl -fsS localhost:8080/api/health` returns 200, `curl localhost:8080/` returns the SPA
   `index.html`, `curl localhost:8080/canvas/1` also returns `index.html` (SPA fallback), and
   `docker inspect` health status becomes `healthy`.
3. `docker exec <ctr> id -u` prints `10001`; `/data/gridhaven.db` exists inside the container.
4. With `cp .env.example .env`, `docker compose config` is valid; `docker compose config --services`
   lists only `app`; with `COMPOSE_PROFILES=tunnel` it lists `app` and `cloudflared`.
5. `docker compose up -d` then complete first-run setup via `POST /api/auth/setup` and
   `GET /api/canvases` (with session) returns the seeded demo canvas.
6. `ci/workflows/docker.yml` and updated `ci.yml` are valid YAML (`python -c "import yaml,sys;..."`);
   nothing is created under `.github/`.
7. `make lint test build` still pass. If Docker is unavailable in the session, say so in the commit
   body and verify criteria 4 and 6 statically.
