# Agent installer and served bundle (34e1)

## Goal
The Add-agent dialog already shows `curl -fsSL <origin>/agent/install.sh | sh -s -- --url <origin> --token gha_... --name vps-1 --tags a,b`
(see `frontend/src/settings/agentInstall.ts`). Make that command work: the server serves the installer and the
agent bundle, the installer sets up a hardened systemd service. Also make `npx gridhaven-agent` possible. No UI work.

## Files
- `agent/packaging/install.sh` (new, POSIX `sh`, NOT bash; must pass `shellcheck -s sh`).
- `agent/scripts/package.mjs` (new, Node built-ins only): after esbuild, write `dist/gridhaven-agent.mjs.sha256`
  (`<hex>  gridhaven-agent.mjs\n`) and copy `packaging/install.sh` to `dist/install.sh`.
- `agent/package.json`: `build` runs esbuild then `node scripts/package.mjs`; remove `"private"`; add
  `"files": ["dist/gridhaven-agent.mjs", "README.md"]`, `"prepublishOnly": "npm run build"`, `"license": "MIT"`.
- `agent/README.md` (new, short: npx quick try, installer one-liner, link to docs/agent.md which comes in 34e2).
- `backend/gridhaven/config.py`: `agent_dist_dir: Path | None` (`GRIDHAVEN_AGENT_DIST_DIR`), default `<repo>/agent/dist`.
- `backend/gridhaven/api/agent_files.py` (new) router, mounted on the app root (not under `/api`), unauthenticated,
  registered BEFORE the SPA catch-all in `main.py`.
- `backend/tests/test_agent_files.py` (new). `.env.example` + `docs/configuration.md`: document the new variable.
- `Dockerfile`: new `agent` stage (node:22-bookworm-slim, `npm ci && npm run build`), copy `agent/dist` to `/app/agent`,
  `ENV GRIDHAVEN_AGENT_DIST_DIR=/app/agent`.
- `scripts/build-release.sh`: build agent and copy `agent/dist/{gridhaven-agent.mjs,.sha256,install.sh}` to `$NAME/agent/`;
  `scripts/install.sh` writes `GRIDHAVEN_AGENT_DIST_DIR=$CURRENT/agent` next to `GRIDHAVEN_STATIC_DIR` (both places).
- `scripts/tests/test_agent_install.sh` (new offline harness) and add it to the `scripts` job in `ci/workflows/ci.yml`;
  the `agent` CI job also runs `npm pack --dry-run`.

## Routes (GET, no auth, no session)
- `/agent/install.sh` -> `text/x-shellscript; charset=utf-8`, `Cache-Control: no-cache`
- `/agent/gridhaven-agent.mjs` -> `text/javascript`; `/agent/gridhaven-agent.mjs.sha256` -> `text/plain`
- Missing file -> 404 `{"detail": "agent bundle not built"}`. Any other `/agent/<x>` -> 404 (no path traversal).
- Share-key/read-only and session middleware must not block these paths.

## Installer contract
`install.sh [install|uninstall|print-unit] --url U (--token gha_|--key ghk_) [--name N] [--tags a,b] [--interval S] [--no-systemd]`
- Test overrides via env: `GRIDHAVEN_AGENT_PREFIX` (default `/opt/gridhaven-agent`), `GRIDHAVEN_AGENT_ENV_FILE`
  (`/etc/gridhaven-agent.env`), `GRIDHAVEN_AGENT_STATE_DIR` (`/var/lib/gridhaven-agent`), `GRIDHAVEN_AGENT_UNIT_DIR`
  (`/etc/systemd/system`), `GRIDHAVEN_AGENT_NO_ROOT=1` (skip root check, useradd, chown).
- Exit codes: 2 bad args (URL not http(s), token not `gha_`, key not `ghk_`, neither given on first install),
  3 Node missing or major < 22 (print NodeSource/distro hint), 4 download or sha256 mismatch, 5 not root.
- Downloads `<url>/agent/gridhaven-agent.mjs` and `.sha256` with curl, else wget; verifies with `sha256sum`;
  installs atomically (temp file + mv) to `$PREFIX/gridhaven-agent.mjs`, mode 0755.
- System user `gridhaven-agent` (nologin, no home). Env file: owner root, group gridhaven-agent, mode 0640, keys
  `GRIDHAVEN_URL`, `GRIDHAVEN_AGENT_TOKEN` or `GRIDHAVEN_ENROLMENT_KEY`, `AGENT_NAME`, `AGENT_TAGS`, `GRIDHAVEN_INTERVAL`.
  Values single-quoted safely. Re-running without credentials keeps the existing env file and state dir (upgrade path).
- Unit `gridhaven-agent.service`: `User=gridhaven-agent`, `ExecStart=<node path> $PREFIX/gridhaven-agent.mjs --env-file ...
  --state-dir ...`, `Restart=on-failure`, `RestartSec=5`, `StateDirectory=gridhaven-agent`, `NoNewPrivileges=yes`,
  `ProtectSystem=strict`, `ProtectHome=yes`, `ReadWritePaths=<state dir>`, `PrivateTmp=yes`, `PrivateDevices=yes`,
  `ProtectKernelTunables/Modules/Logs=yes`, `ProtectControlGroups=yes`, `RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX`,
  `RestrictNamespaces=yes`, `LockPersonality=yes`, `CapabilityBoundingSet=`, `SystemCallArchitectures=native`.
  Do NOT set `MemoryDenyWriteExecute` (breaks V8 JIT). Comment: add `SupplementaryGroups=docker` for container reporting.
- After install: `systemctl daemon-reload && systemctl enable --now`, then run `doctor` as the service user and print
  its output; `--no-systemd` only writes files and prints the unit path. `uninstall` stops/removes unit and binary,
  keeps env file and state dir, prints how to purge. Never echo the token/key to stdout.

## Acceptance criteria
1. `cd agent && npm run build` produces `dist/gridhaven-agent.mjs`, a matching `.sha256` and `dist/install.sh`;
   `npm pack --dry-run` lists only package.json, README.md and the bundle; lint/typecheck/test still pass.
2. pytest: the three routes return 200 with right content types without a session when files exist (tmp dir via
   settings), 404 JSON when absent, `/agent/../pyproject.toml` and `/agent/other` 404, `/api/...` auth unchanged.
3. `shellcheck -s sh agent/packaging/install.sh` clean; `sh -n` passes under dash.
4. `test_agent_install.sh` (no root, no systemd, `--no-systemd`, serves `agent/dist` with `python3 -m http.server`):
   happy path installs bundle + env file (mode 0640, contains AGENT_NAME and token, token not in stdout); `print-unit`
   contains every hardening line above; wrong sha256 -> exit 4 and no bundle left; bad token prefix -> 2;
   fake `node` on PATH reporting v20 -> 3; re-run without `--token` keeps env file unchanged; uninstall removes bundle.
5. `docker build .` succeeds and `curl localhost:8080/agent/install.sh` returns the script from the image.
6. Existing `scripts/tests/test_install.sh` and the full backend/frontend suites stay green; ruff clean.
