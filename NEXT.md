# Bare-metal installer and release tarball (21)

Goal: `scripts/install.sh` installs Gridhaven on any Debian 12/13 or Ubuntu 22.04+ host from a release
tarball, runs it under systemd, is idempotent, supports `update`, and adds `cloudflared.service` only
when a tunnel token is present. CI builds the tarball and attaches it to the GitHub release on tag.

## Files
- `scripts/build-release.sh` (new): builds `dist/gridhaven-<version>.tar.gz` (version from
  `backend/pyproject.toml`, override with `$1`). Runs `npm ci && npm run build` in `frontend/`.
  Tarball top dir `gridhaven-<version>/` containing `backend/pyproject.toml`, `backend/gridhaven/`
  (no `__pycache__`, no tests), `static/` (frontend dist), `LICENSE`, `.env.example`, `VERSION`.
  Also writes `dist/gridhaven-<version>.tar.gz.sha256`.
- `scripts/install.sh` (new, `#!/usr/bin/env bash`, `set -euo pipefail`, shellcheck-clean).
- `scripts/tests/test_install.sh` (new): offline test harness (see acceptance).
- `ci/workflows/release.yml` (new): on tag `v*`, run build-release.sh with version from tag (strip `v`),
  upload tarball + sha256 to the GitHub release (`softprops/action-gh-release@v2`), `permissions: contents: write`.
- `ci/workflows/ci.yml`: add job `scripts`: install shellcheck, `shellcheck scripts/*.sh scripts/tests/*.sh`,
  run `bash scripts/tests/test_install.sh`.
- `Makefile`: targets `release` (build-release.sh) and `shellcheck`.

## install.sh behaviour
Usage: `install.sh [install|update|uninstall|print-unit|print-env] [options]`; default `install`.
Options (each also an env var): `--version X` (GRIDHAVEN_VERSION, default `latest` via GitHub API
`repos/gridhaven/gridhaven/releases/latest`), `--tarball PATH_OR_URL` (GRIDHAVEN_TARBALL, skips download),
`--port N` (GRIDHAVEN_PORT, 8080), `--tunnel-token T` (CF_TUNNEL_TOKEN), `--prefix DIR` (GRIDHAVEN_PREFIX,
`/opt/gridhaven`), `--no-systemd` (skip systemctl/useradd, for tests/containers), `-h|--help`.
Install steps, each skipped if already done:
1. Require root unless `--no-systemd`; require Debian/Ubuntu via `/etc/os-release` (else exit 2 with message).
2. apt: `ca-certificates curl tar iputils-ping nmap` (skip with `--no-systemd`).
3. Python >= 3.12: use system `python3` if new enough, else install `uv` into `$PREFIX/bin` from the
   astral GitHub release and create the venv with `uv venv --python 3.12`. Debian 12 ships 3.11, so this path is required.
4. System user `gridhaven` (nologin, home `$PREFIX`). Dirs: `$PREFIX/releases/<ver>`, symlink
   `$PREFIX/current`, venv `$PREFIX/venv`, data `/var/lib/gridhaven` (prefix-relative `$PREFIX/data` with `--no-systemd`).
5. Extract tarball into `releases/<ver>`, verify sha256 when the `.sha256` sibling is available,
   `pip install` `current/backend` into the venv, atomically repoint `current`.
6. Env file `/etc/gridhaven/gridhaven.env` (mode 0640, root:gridhaven): created once from
   `print-env`; never overwrite existing values. Generates `GRIDHAVEN_SECRET_KEY` with `openssl rand -hex 32`
   (fallback `head -c32 /dev/urandom | od`). Sets `GRIDHAVEN_DATA_DIR`, `GRIDHAVEN_STATIC_DIR=$PREFIX/current/static`,
   `GRIDHAVEN_PORT`. Adds/updates `GRIDHAVEN_TUNNEL_METRICS_URL=http://127.0.0.1:20241` when tunnel enabled.
7. Run `$PREFIX/venv/bin/gridhaven migrate` as the service user with the env file loaded.
8. `gridhaven.service` (`print-unit` prints it): `User=gridhaven`, `EnvironmentFile=`, ExecStart uvicorn
   `gridhaven.main:create_app --factory --host 0.0.0.0 --port ${GRIDHAVEN_PORT}`, `Restart=on-failure`,
   `NoNewPrivileges=yes`, `ProtectSystem=strict`, `ReadWritePaths=<data dir>`, `AmbientCapabilities=CAP_NET_RAW`
   (ping). Only rewrite + `daemon-reload` if content changed. `systemctl enable --now`.
9. Tunnel: if token given (flag, env, or already in `/etc/gridhaven/cloudflared.env`), download cloudflared
   `.deb` for `dpkg --print-architecture` (amd64/arm64) from GitHub latest release if `cloudflared` missing,
   write token to `/etc/gridhaven/cloudflared.env` (0600), unit `cloudflared.service` running
   `cloudflared tunnel --no-autoupdate --metrics 127.0.0.1:20241 run` with `TUNNEL_TOKEN` from env file.
   Never print the token. No token: do not create the unit.
10. Wait up to 30 s for `http://127.0.0.1:$PORT/api/health`, print URL (`hostname -I` first addr) and next steps.
`update`: steps 3, 5, 7, restart service; keeps env file and data; prunes old releases keeping 2.
`uninstall`: stop/disable units, remove units and `$PREFIX`; keep data and `/etc/gridhaven` unless `--purge`.

## Acceptance criteria
- `shellcheck scripts/*.sh scripts/tests/*.sh` exits 0.
- `bash scripts/build-release.sh 0.0.0-test` produces the tarball with the listed layout and a valid sha256.
- `scripts/tests/test_install.sh` (no root, no network: uses the built tarball via `--tarball`,
  temp `--prefix`, `--no-systemd`) asserts: install exits 0; `current` symlink and venv exist;
  `gridhaven --help` works from the venv; env file has a 64-hex secret; second run exits 0 and keeps the
  same secret; `update` with a second tarball version repoints `current`; `print-unit` contains
  `CAP_NET_RAW` and `EnvironmentFile`; without a token no cloudflared unit/env file is written,
  with `--tunnel-token abc` the token is not in stdout/stderr. For `--no-systemd`, `/etc` paths
  live under `$PREFIX/etc`.
- `install.sh --help` exits 0; unknown option exits 2; non-Debian `/etc/os-release` exits 2
  (overridable path `GRIDHAVEN_OS_RELEASE` for the test).
- Existing `make lint test build` stay green. Commit `feat: bare-metal installer and release tarball (21)`.
