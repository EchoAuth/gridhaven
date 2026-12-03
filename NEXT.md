# Agent Docker image, publishing and docs (34e2)

## Goal
Run the node agent as a container that reports the host's own metrics, publish it (GHCR multi-arch +
npm) on tag, prove server plus agent work end to end, and document the agent. No UI work.

## Files
1. `agent/src/collect.ts` + `agent/src/config.ts` + `agent/src/cli.ts` help: new optional
   `GRIDHAVEN_HOST_ROOT` (flag `--host-root`, default empty). When set, every `/proc/*` read uses
   `<root>/proc/...` and disk `statfs` uses `<root><mount>`. Reported `mount` paths stay host paths
   (no prefix). `state.ts` machine-id lookup also tries `<root>/etc/machine-id` first. Pass the
   value via config into `collect()` (add a param; keep the default behaviour unchanged).
2. `agent/tests/collect.test.ts`: fixture tree under `agent/tests/fixtures/hostroot/proc/...`
   proves reads come from the prefix, and reported mounts have no prefix.
3. `agent/Dockerfile`: build stage `node:22-bookworm-slim` (npm ci, npm run build); runtime
   `node:22-bookworm-slim` with only `dist/gridhaven-agent.mjs`, non-root user uid 10002,
   `ENV GRIDHAVEN_STATE_DIR=/var/lib/gridhaven-agent GRIDHAVEN_HOST_ROOT=/host`, `VOLUME` on the
   state dir, `ENTRYPOINT ["node","/app/gridhaven-agent.mjs"]`, OCI labels (source, licenses=MIT,
   version via `ARG VERSION`). `HEALTHCHECK` none (agent is a client). Add `agent/.dockerignore`
   (node_modules, dist, tests).
4. `examples/agent-compose.yml`: service `gridhaven-agent`, image
   `ghcr.io/OWNER/gridhaven-agent:latest`, `restart: unless-stopped`, `pid: host`,
   `network_mode: host`, mounts `/proc:/host/proc:ro`, `/:/host:ro,rslave` (disks),
   `/etc/machine-id:/host/etc/machine-id:ro`, named volume for state, `env_file: agent.env`;
   docker socket mount commented out with `GRIDHAVEN_DOCKER=1` note. Plus
   `examples/agent.env.example` (URL, token, name, tags, interval; no real secrets).
5. `ci/workflows/agent-publish.yml` on tags `v*` + workflow_dispatch:
   job `image`: qemu + buildx + GHCR login, metadata-action for
   `ghcr.io/${{ github.repository_owner }}/gridhaven-agent` (semver, major.minor, latest),
   context `agent`, platforms `linux/amd64,linux/arm64`, gha cache.
   job `npm`: setup-node 22 with `registry-url: https://registry.npmjs.org`, in `agent/`:
   `npm ci`, `npm version "${GITHUB_REF_NAME#v}" --no-git-tag-version --allow-same-version`,
   `npm publish --provenance --access public` with `NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}`;
   skip the job when the secret is empty (`if:` on an env check). Permissions: contents read,
   packages write, id-token write.
6. `scripts/tests/test_agent_e2e.sh` (bash, set -euo pipefail, trap cleanup): temp data dir,
   `GRIDHAVEN_SECRET_KEY=test`, `gridhaven migrate`, start uvicorn on a free port, wait for
   `/api/health`; `POST /api/auth/setup` (cookie jar), `POST /api/agent-tokens`
   `{"name":"e2e-host","tags":["e2e"]}` -> read `token`; run
   `node agent/dist/gridhaven-agent.mjs --url ... --token ... --name e2e-host --state-dir $tmp/state --once`
   (build the bundle first if missing); assert exit 0, then `GET /api/agent-tokens` shows the
   token's `agent.online == true` and `agent.last_seen_at` non-null, and `GET /api/agents` lists
   one agent with a `node_id`. Also run `doctor` and assert exit 0. Use python3 for JSON parsing.
   Add to `ci/workflows/ci.yml` (a step in the existing agent or scripts job, after backend
   install and agent build) and a `make agent-e2e` target.
7. `docs/agent.md`: what it collects, install options (one-liner, npx, Docker/compose, manual
   bundle), full config table (every flag/env var in `config.ts`, incl. `GRIDHAVEN_HOST_ROOT`,
   `GRIDHAVEN_DOCKER`, `GRIDHAVEN_DOCKER_SOCKET`, `GRIDHAVEN_CHECKS` syntax with examples),
   enrolment tokens vs keys, offline buffer and backoff, `doctor`, security notes (scope, read-only
   mounts, token storage), troubleshooting, uninstall. Link it from `docs/pages.md` if Agents is
   mentioned there.
8. `README.md`: new `## Node agent` section after Cloudflare Tunnel (3 install paths, link to
   docs/agent.md); update the line 8 sentence to link docs/agent.md. `agent/README.md`: Docker
   snippet. The link check script (`scripts/check-links.py`) must pass.

## Acceptance criteria
- `cd agent && npm run lint && npm run typecheck && npm test && npm run build` pass; new
  host-root test included.
- `docker build -f agent/Dockerfile agent` succeeds (if Docker is available); the image runs as
  uid 10002 and `docker run --rm IMAGE --help` prints usage.
- `bash scripts/tests/test_agent_e2e.sh` exits 0 locally; existing `test_agent_install.sh` still passes.
- `ruff check`, `ruff format --check`, `pytest` in backend pass (no backend behaviour change).
- `actionlint` (if installed) or a YAML parse of every file in `ci/workflows/` succeeds.
- `python3 scripts/check-links.py` passes; `docs/agent.md` exists and every env var in
  `agent/src/config.ts` appears in it (verify with grep).
- No secrets committed; `examples/agent.env.example` uses placeholders only.
