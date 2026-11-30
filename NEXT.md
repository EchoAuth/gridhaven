# Proxmox LXC script

## Goal
`scripts/proxmox-lxc.sh`, run as root on a Proxmox VE host, creates an unprivileged Debian 12 or 13
container and installs Gridhaven inside it by running `scripts/install.sh`. Idempotent; `update`
subcommand upgrades an existing container. Shellcheck-clean. No UI work in this milestone.

## Files
- Create `scripts/proxmox-lxc.sh` (bash, `set -euo pipefail`, executable bit set in git).
- Create `scripts/tests/test_proxmox_lxc.sh`: offline harness using stub `pct`, `pveam`, `pvesm`,
  `pvesh` executables placed first on `PATH` in a temp dir; each stub appends its argv to a log file.
- Edit `ci/workflows/ci.yml` job `scripts`: add `- run: bash scripts/tests/test_proxmox_lxc.sh`
  after the install test (shellcheck glob already covers the new files). Do NOT touch `.github/`.
- Edit `Makefile`: add `test-scripts` target running shellcheck plus both harnesses (if absent).

## CLI
`proxmox-lxc.sh [create|update|print-config] [options]` (default `create`). Options, each with env var:
- `--ctid N` [GH_CTID] default: `pvesh get /cluster/nextid`
- `--hostname H` [GH_HOSTNAME] default `gridhaven`
- `--storage S` [GH_STORAGE] rootfs storage, default `local-lvm`
- `--template-storage S` [GH_TEMPLATE_STORAGE] default `local`
- `--bridge B` [GH_BRIDGE] default `vmbr0`; `--ip CIDR|dhcp` [GH_IP] default `dhcp`; `--gateway G`
- `--cores N` default 2, `--memory MB` default 1024, `--disk GB` default 8
- `--debian 12|13` [GH_DEBIAN] default 12
- `--version X`, `--port N`, `--tunnel-token T` [CF_TUNNEL_TOKEN]: passed through to install.sh
- `--installer PATH|URL` [GH_INSTALLER] default raw GitHub URL of `scripts/install.sh` on `main`
- `-y|--yes` non-interactive: no prompts, use flags/defaults. `-h|--help` usage, exit 0.
Without `--yes` and with a TTY on stdin, prompt for CTID, storage, bridge, cores, RAM, disk, showing
defaults in brackets; empty answer keeps the default. Without a TTY behave as `--yes`.
Exit codes: 0 ok, 2 bad usage/validation (non-numeric ctid/cores/memory/disk, debian not 12/13,
unknown option), 3 not a PVE host (`pct` missing) or not root (skip root check when
`GH_SKIP_ROOT_CHECK=1`, used by tests).

## Behaviour
- `create`: resolve template via `pveam update` + `pveam available --section system`, pick newest
  `debian-<N>-standard_*_amd64.tar.zst` (arm64 hosts: `_arm64`), `pveam download` only if
  `pveam list <template-storage>` lacks it.
- If `pct status <ctid>` succeeds: when the container's hostname (`pct config`) equals `--hostname`,
  skip creation and continue (idempotent re-run); otherwise exit 2 "CTID in use".
- `pct create <ctid> <tmpl> --unprivileged 1 --features nesting=1 --hostname H --cores N
  --memory MB --swap 512 --rootfs <storage>:<disk> --net0 name=eth0,bridge=B,ip=dhcp|CIDR[,gw=G]
  --onboot 1 --start 1 --tags gridhaven`.
- Wait for network inside CT (`pct exec <ctid> -- getent hosts deb.debian.org`, up to 60 s, poll 2 s;
  `GH_WAIT_SECS` overrides for tests).
- Install: `pct exec` apt-get install curl ca-certificates; copy installer in with `pct push` when
  `--installer` is a local path, else `curl -fsSL` it inside; run
  `bash /root/install.sh install --version X --port N [--tunnel-token T]`. Token passed via env
  (`pct exec <ctid> -- env CF_TUNNEL_TOKEN=... bash ...`), never echoed; logs show `***`.
- Finish: print `http://<ip>:<port>` using `pct exec <ctid> -- hostname -I` first address.
- `update`: requires existing `--ctid`; runs `install.sh update [--version X]` inside; also passes
  `--tunnel-token` if given (enables tunnel on existing CT). Exit 2 if CT missing.
- `print-config`: print resolved settings (token masked) and exit 0, no PVE commands besides nextid.

## Acceptance criteria (tested by scripts/tests/test_proxmox_lxc.sh unless noted)
1. `shellcheck scripts/*.sh scripts/tests/*.sh` passes with no warnings (no blanket disables).
2. `--help` exits 0; unknown option, `--ctid abc`, `--debian 11` each exit 2.
3. With `pct` absent from PATH, `create --yes` exits 3.
4. `create --yes --ctid 120 --storage fast --bridge vmbr1 --cores 4 --memory 2048 --disk 16`
   logs a `pct create 120` call containing `--unprivileged 1`, `--rootfs fast:16`, `bridge=vmbr1`,
   `--cores 4`, `--memory 2048`, and a `debian-12-standard` template; exit 0.
5. `--debian 13` selects the debian-13 template from stub `pveam available` output.
6. Template already in `pveam list` output: no `pveam download` call logged.
7. Re-run when stub `pct status 120` succeeds and `pct config` reports `hostname: gridhaven`: no
   `pct create` logged, install still runs, exit 0. Different hostname: exit 2.
8. `update --yes --ctid 120` logs a `pct exec 120` call running `install.sh update`; missing CT exits 2.
9. `--tunnel-token secret123`: the string `secret123` never appears in stdout/stderr; it is passed to
   the `pct exec` env.
10. `print-config` with a token prints `***` in place of it.
11. Existing `scripts/tests/test_install.sh` and backend/frontend suites still pass.
