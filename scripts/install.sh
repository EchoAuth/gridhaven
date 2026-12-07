#!/usr/bin/env bash
# Gridhaven bare-metal installer for Debian 12/13 and Ubuntu 22.04+.
# Usage: install.sh [install|update|uninstall|print-unit|print-env] [options]
set -euo pipefail

REPO="EchoAuth/gridhaven"
SERVICE_USER="gridhaven"
TUNNEL_METRICS="127.0.0.1:20241"

CMD="install"
VERSION="${GRIDHAVEN_VERSION:-latest}"
TARBALL="${GRIDHAVEN_TARBALL:-}"
PORT="${GRIDHAVEN_PORT:-8080}"
PORT_EXPLICIT=0
[ -z "${GRIDHAVEN_PORT:-}" ] || PORT_EXPLICIT=1
TUNNEL_TOKEN="${CF_TUNNEL_TOKEN:-}"
PREFIX="${GRIDHAVEN_PREFIX:-/opt/gridhaven}"
NO_SYSTEMD=0
PURGE=0
OS_RELEASE="${GRIDHAVEN_OS_RELEASE:-/etc/os-release}"
PYTHON_OVERRIDE="${GRIDHAVEN_PYTHON:-}"

log() { printf '==> %s\n' "$*"; }
warn() { printf 'warning: %s\n' "$*" >&2; }
die() {
  local code="$1"
  shift
  printf 'error: %s\n' "$*" >&2
  exit "$code"
}

usage() {
  cat <<'USAGE'
Usage: install.sh [install|update|uninstall|print-unit|print-env] [options]

Commands:
  install      Install or repair Gridhaven (default)
  update       Install a newer release, migrate, restart; keeps env file and data
  uninstall    Stop and remove services and the install prefix (keeps data and config)
  print-unit   Print the gridhaven.service unit
  print-env    Print a fresh environment file

Options (each also settable through the env var in brackets):
  --version X         Release to install, default latest      [GRIDHAVEN_VERSION]
  --tarball PATH|URL  Use this release tarball, skip download  [GRIDHAVEN_TARBALL]
  --port N            HTTP port, default 8080                  [GRIDHAVEN_PORT]
  --tunnel-token T    Cloudflare tunnel token; adds cloudflared.service [CF_TUNNEL_TOKEN]
  --prefix DIR        Install prefix, default /opt/gridhaven   [GRIDHAVEN_PREFIX]
  --purge             With uninstall: also delete data and /etc/gridhaven
  --no-systemd        Skip systemctl, useradd, apt and root checks (tests, containers)
  -h, --help          Show this help

Other env: GRIDHAVEN_PYTHON (interpreter to build the venv from), GRIDHAVEN_OS_RELEASE.
USAGE
}

# ---- argument parsing -------------------------------------------------------
if [ $# -gt 0 ]; then
  case "$1" in
    install | update | uninstall | print-unit | print-env)
      CMD="$1"
      shift
      ;;
  esac
fi

need_arg() {
  if [ $# -lt 2 ] || [ -z "$2" ]; then
    die 2 "option $1 needs a value"
  fi
}

while [ $# -gt 0 ]; do
  case "$1" in
    --version)
      need_arg "$@"
      VERSION="$2"
      shift 2
      ;;
    --tarball)
      need_arg "$@"
      TARBALL="$2"
      shift 2
      ;;
    --port)
      need_arg "$@"
      PORT="$2"
      PORT_EXPLICIT=1
      shift 2
      ;;
    --tunnel-token)
      need_arg "$@"
      TUNNEL_TOKEN="$2"
      shift 2
      ;;
    --prefix)
      need_arg "$@"
      PREFIX="$2"
      shift 2
      ;;
    --purge)
      PURGE=1
      shift
      ;;
    --no-systemd)
      NO_SYSTEMD=1
      shift
      ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      usage >&2
      die 2 "unknown option: $1"
      ;;
  esac
done

case "$PORT" in
  '' | *[!0-9]*) die 2 "--port must be a number" ;;
esac
PREFIX="${PREFIX%/}"
[ -n "$PREFIX" ] || die 2 "--prefix must not be /"

# ---- paths ------------------------------------------------------------------
if [ "$NO_SYSTEMD" -eq 1 ]; then
  ETC_DIR="$PREFIX/etc"
  DATA_DIR="$PREFIX/data"
  UNIT_DIR="$PREFIX/etc/systemd/system"
else
  ETC_DIR="/etc/gridhaven"
  DATA_DIR="/var/lib/gridhaven"
  UNIT_DIR="/etc/systemd/system"
fi
ENV_FILE="$ETC_DIR/gridhaven.env"
CF_ENV_FILE="$ETC_DIR/cloudflared.env"
VENV="$PREFIX/venv"
RELEASES="$PREFIX/releases"
CURRENT="$PREFIX/current"

# ---- helpers ----------------------------------------------------------------
gen_secret() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex 32
  else
    head -c32 /dev/urandom | od -An -tx1 | tr -d ' \n'
    echo
  fi
}

print_env() {
  cat <<EOF
# Gridhaven environment. Managed by install.sh; existing values are never overwritten.
GRIDHAVEN_SECRET_KEY=$(gen_secret)
GRIDHAVEN_DATA_DIR=$DATA_DIR
GRIDHAVEN_STATIC_DIR=$CURRENT/static
GRIDHAVEN_AGENT_DIST_DIR=$CURRENT/agent
GRIDHAVEN_PORT=$PORT
EOF
}

print_unit() {
  cat <<EOF
[Unit]
Description=Gridhaven homelab canvas
After=network-online.target
Wants=network-online.target

[Service]
User=$SERVICE_USER
Group=$SERVICE_USER
EnvironmentFile=$ENV_FILE
WorkingDirectory=$DATA_DIR
ExecStart=$VENV/bin/uvicorn gridhaven.main:create_app --factory --host 0.0.0.0 --port \${GRIDHAVEN_PORT}
Restart=on-failure
RestartSec=3
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
ReadWritePaths=$DATA_DIR
AmbientCapabilities=CAP_NET_RAW

[Install]
WantedBy=multi-user.target
EOF
}

print_cloudflared_unit() {
  cat <<EOF
[Unit]
Description=Cloudflare tunnel for Gridhaven
After=network-online.target gridhaven.service
Wants=network-online.target

[Service]
User=$SERVICE_USER
Group=$SERVICE_USER
EnvironmentFile=$CF_ENV_FILE
ExecStart=/usr/bin/cloudflared tunnel --no-autoupdate --metrics $TUNNEL_METRICS run
Restart=on-failure
RestartSec=5
NoNewPrivileges=yes

[Install]
WantedBy=multi-user.target
EOF
}

case "$CMD" in
  print-unit)
    print_unit
    exit 0
    ;;
  print-env)
    print_env
    exit 0
    ;;
esac

sysctl_do() {
  [ "$NO_SYSTEMD" -eq 1 ] || systemctl "$@"
}

as_service_user() {
  if [ "$NO_SYSTEMD" -eq 1 ]; then
    "$@"
  else
    runuser -u "$SERVICE_USER" -- "$@"
  fi
}

# Write stdin to $1 with mode $2 only when content changed. Returns 0 if written.
write_if_changed() {
  local dest="$1" mode="$2" tmp
  tmp="$(mktemp)"
  cat >"$tmp"
  if [ -f "$dest" ] && cmp -s "$tmp" "$dest"; then
    rm -f "$tmp"
    return 1
  fi
  install -m "$mode" "$tmp" "$dest"
  rm -f "$tmp"
  return 0
}

# Set KEY=VALUE in the env file; mode "keep" leaves an existing key alone.
env_set() {
  local key="$1" value="$2" mode="${3:-keep}" tmp
  if grep -q "^${key}=" "$ENV_FILE"; then
    [ "$mode" != "keep" ] || return 0
    tmp="$(mktemp)"
    awk -v k="$key" -v v="$value" 'index($0, k "=") == 1 { print k "=" v; next } { print }' "$ENV_FILE" >"$tmp"
    cat "$tmp" >"$ENV_FILE"
    rm -f "$tmp"
  else
    printf '%s=%s\n' "$key" "$value" >>"$ENV_FILE"
  fi
}

TMP_ROOT="$(mktemp -d)"
cleanup() { rm -rf "$TMP_ROOT"; }
trap cleanup EXIT

# ---- steps ------------------------------------------------------------------
check_os() {
  [ -r "$OS_RELEASE" ] || die 2 "cannot read $OS_RELEASE; Debian or Ubuntu required"
  local id id_like version_id
  # shellcheck disable=SC1090
  id="$(. "$OS_RELEASE" && printf '%s' "${ID:-}")"
  # shellcheck disable=SC1090
  id_like="$(. "$OS_RELEASE" && printf '%s' "${ID_LIKE:-}")"
  # shellcheck disable=SC1090
  version_id="$(. "$OS_RELEASE" && printf '%s' "${VERSION_ID:-0}")"
  case "$id" in
    debian)
      [ "${version_id%%.*}" -ge 12 ] 2>/dev/null || die 2 "Debian 12 or newer required (found $version_id)"
      ;;
    ubuntu)
      [ "${version_id%%.*}" -ge 22 ] 2>/dev/null || die 2 "Ubuntu 22.04 or newer required (found $version_id)"
      ;;
    *)
      case " $id_like " in
        *" debian "* | *" ubuntu "*) ;;
        *) die 2 "unsupported OS '${id:-unknown}'; Debian 12/13 or Ubuntu 22.04+ required" ;;
      esac
      ;;
  esac
}

check_root() {
  [ "$NO_SYSTEMD" -eq 1 ] || [ "$(id -u)" -eq 0 ] || die 1 "run as root (try sudo), or use --no-systemd"
}

install_apt_packages() {
  [ "$NO_SYSTEMD" -eq 0 ] || return 0
  local missing=() pkg
  for pkg in ca-certificates curl tar iputils-ping nmap; do
    dpkg -s "$pkg" >/dev/null 2>&1 || missing+=("$pkg")
  done
  if [ ${#missing[@]} -gt 0 ]; then
    log "Installing packages: ${missing[*]}"
    DEBIAN_FRONTEND=noninteractive apt-get update -qq
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends "${missing[@]}"
  fi
}

python_ok() {
  "$1" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 12) else 1)' >/dev/null 2>&1
}

install_uv() {
  [ ! -x "$PREFIX/bin/uv" ] || return 0
  local arch url
  arch="$(uname -m)"
  case "$arch" in
    x86_64 | aarch64) ;;
    *) die 1 "no uv build for $arch; install Python 3.12 and retry" ;;
  esac
  url="https://github.com/astral-sh/uv/releases/latest/download/uv-${arch}-unknown-linux-gnu.tar.gz"
  log "Installing uv into $PREFIX/bin"
  mkdir -p "$PREFIX/bin"
  curl -fsSL "$url" -o "$TMP_ROOT/uv.tar.gz"
  tar -xzf "$TMP_ROOT/uv.tar.gz" -C "$PREFIX/bin" --strip-components=1
  chmod 0755 "$PREFIX/bin/uv"
}

PIP=()
ensure_python() {
  if [ -x "$VENV/bin/python" ] && python_ok "$VENV/bin/python"; then
    log "Virtualenv already present"
  else
    mkdir -p "$PREFIX"
    local py=""
    if [ -n "$PYTHON_OVERRIDE" ]; then
      python_ok "$PYTHON_OVERRIDE" || die 1 "GRIDHAVEN_PYTHON ($PYTHON_OVERRIDE) is not Python 3.12+"
      py="$PYTHON_OVERRIDE"
    elif command -v python3 >/dev/null 2>&1 && python_ok python3; then
      py="python3"
    fi
    rm -rf "$VENV"
    if [ -n "$py" ]; then
      log "Creating virtualenv with $py"
      if ! "$py" -m venv "$VENV" 2>/dev/null; then
        [ "$NO_SYSTEMD" -eq 0 ] || die 1 "python venv module missing"
        DEBIAN_FRONTEND=noninteractive apt-get install -y -qq python3-venv
        "$py" -m venv "$VENV"
      fi
    else
      install_uv
      log "System Python is older than 3.12; creating virtualenv with uv"
      UV_PYTHON_INSTALL_DIR="$PREFIX/python" "$PREFIX/bin/uv" venv --python 3.12 "$VENV"
    fi
  fi
  if [ -x "$PREFIX/bin/uv" ]; then
    PIP=("$PREFIX/bin/uv" pip install --python "$VENV/bin/python" --quiet)
  else
    PIP=("$VENV/bin/python" -m pip install --quiet --disable-pip-version-check)
  fi
}

resolve_version() {
  if [ "$VERSION" != "latest" ]; then
    VERSION="${VERSION#v}"
    return 0
  fi
  log "Looking up the latest release"
  VERSION="$(curl -fsSL "https://api.github.com/repos/$REPO/releases/latest" |
    sed -n 's/.*"tag_name": *"v\{0,1\}\([^"]*\)".*/\1/p' | head -n1)"
  [ -n "$VERSION" ] || die 1 "could not determine the latest release"
}

TARBALL_FILE=""
EXPECTED_SHA=""
fetch_tarball() {
  EXPECTED_SHA=""
  if [ -z "$TARBALL" ]; then
    resolve_version
    TARBALL="https://github.com/$REPO/releases/download/v$VERSION/gridhaven-$VERSION.tar.gz"
  fi
  case "$TARBALL" in
    http://* | https://*)
      log "Downloading $TARBALL"
      TARBALL_FILE="$TMP_ROOT/release.tar.gz"
      curl -fsSL "$TARBALL" -o "$TARBALL_FILE"
      if curl -fsSL "$TARBALL.sha256" -o "$TMP_ROOT/release.sha256" 2>/dev/null; then
        EXPECTED_SHA="$(awk '{print $1; exit}' "$TMP_ROOT/release.sha256")"
      fi
      ;;
    *)
      [ -f "$TARBALL" ] || die 1 "tarball not found: $TARBALL"
      TARBALL_FILE="$TARBALL"
      if [ -f "$TARBALL.sha256" ]; then
        EXPECTED_SHA="$(awk '{print $1; exit}' "$TARBALL.sha256")"
      fi
      ;;
  esac
  if [ -n "$EXPECTED_SHA" ]; then
    local actual
    actual="$(sha256sum "$TARBALL_FILE" | awk '{print $1}')"
    [ "$actual" = "$EXPECTED_SHA" ] || die 1 "sha256 mismatch for $TARBALL"
    log "sha256 verified"
  else
    warn "no .sha256 available; skipping checksum verification"
  fi
}

RELEASE_DIR=""
RELEASE_VERSION=""
extract_release() {
  local stage="$TMP_ROOT/stage" top ver
  mkdir -p "$stage" "$RELEASES"
  tar -xzf "$TARBALL_FILE" -C "$stage"
  top="$(find "$stage" -mindepth 1 -maxdepth 1 -type d | head -n1)"
  if [ -z "$top" ] || [ ! -f "$top/backend/pyproject.toml" ]; then
    die 1 "tarball has an unexpected layout"
  fi
  if [ -f "$top/VERSION" ]; then
    ver="$(tr -d ' \n\r' <"$top/VERSION")"
  else
    ver="$(basename "$top")"
    ver="${ver#gridhaven-}"
  fi
  [ -n "$ver" ] || die 1 "cannot determine release version"
  RELEASE_DIR="$RELEASES/$ver"
  if [ -d "$RELEASE_DIR/backend" ]; then
    log "Release $ver already extracted"
  else
    rm -rf "$RELEASE_DIR"
    mv "$top" "$RELEASE_DIR"
    log "Extracted release $ver"
  fi
  RELEASE_VERSION="$ver"
}

install_package() {
  log "Installing Python package"
  "${PIP[@]}" "$RELEASE_DIR/backend"
  "${PIP[@]}" --force-reinstall --no-deps "$RELEASE_DIR/backend"
}

repoint_current() {
  ln -sfn "$RELEASE_DIR" "$CURRENT.new"
  mv -Tf "$CURRENT.new" "$CURRENT"
  log "current -> $RELEASE_VERSION"
}

ensure_user_and_dirs() {
  mkdir -p "$PREFIX" "$RELEASES" "$DATA_DIR" "$ETC_DIR"
  chmod 0755 "$PREFIX"
  if [ "$NO_SYSTEMD" -eq 0 ]; then
    if ! id -u "$SERVICE_USER" >/dev/null 2>&1; then
      log "Creating system user $SERVICE_USER"
      useradd --system --home-dir "$PREFIX" --no-create-home --shell /usr/sbin/nologin "$SERVICE_USER"
    fi
    chown "$SERVICE_USER:$SERVICE_USER" "$DATA_DIR"
    chmod 0750 "$DATA_DIR"
  fi
}

ensure_env_file() {
  if [ ! -f "$ENV_FILE" ]; then
    log "Writing $ENV_FILE"
    (umask 027 && print_env >"$ENV_FILE")
  fi
  # Fill in anything an older file lacks, never touching existing values.
  env_set GRIDHAVEN_DATA_DIR "$DATA_DIR"
  env_set GRIDHAVEN_STATIC_DIR "$CURRENT/static"
  env_set GRIDHAVEN_AGENT_DIST_DIR "$CURRENT/agent"
  env_set GRIDHAVEN_PORT "$PORT"
  grep -q '^GRIDHAVEN_SECRET_KEY=.' "$ENV_FILE" || env_set GRIDHAVEN_SECRET_KEY "$(gen_secret)" replace
  [ "$PORT_EXPLICIT" -eq 0 ] || env_set GRIDHAVEN_PORT "$PORT" replace
  [ -z "$TUNNEL_TOKEN" ] || env_set GRIDHAVEN_TUNNEL_METRICS_URL "http://$TUNNEL_METRICS" replace
  chmod 0640 "$ENV_FILE"
  if [ "$NO_SYSTEMD" -eq 0 ]; then
    chown "root:$SERVICE_USER" "$ENV_FILE"
  fi
}

env_value() { grep "^$1=" "$ENV_FILE" | head -n1 | cut -d= -f2- || true; }

run_migrate() {
  log "Applying database migrations"
  # shellcheck disable=SC2016
  as_service_user env -i PATH="$VENV/bin:/usr/bin:/bin" ENV_FILE="$ENV_FILE" VENV="$VENV" \
    bash -c 'set -a; . "$ENV_FILE"; set +a; exec "$VENV/bin/gridhaven" migrate'
}

install_service() {
  mkdir -p "$UNIT_DIR"
  if print_unit | write_if_changed "$UNIT_DIR/gridhaven.service" 0644; then
    log "Wrote gridhaven.service"
    sysctl_do daemon-reload
  fi
  sysctl_do enable --now gridhaven.service
}

ensure_tunnel() {
  if [ -z "$TUNNEL_TOKEN" ] && [ -f "$CF_ENV_FILE" ]; then
    TUNNEL_TOKEN="$(grep '^TUNNEL_TOKEN=' "$CF_ENV_FILE" | head -n1 | cut -d= -f2- || true)"
  fi
  if [ -z "$TUNNEL_TOKEN" ]; then
    log "No tunnel token; skipping cloudflared"
    return 0
  fi
  if [ "$NO_SYSTEMD" -eq 0 ] && ! command -v cloudflared >/dev/null 2>&1; then
    local arch deb
    arch="$(dpkg --print-architecture)"
    case "$arch" in
      amd64 | arm64) ;;
      *) die 1 "cloudflared has no package for $arch" ;;
    esac
    deb="$TMP_ROOT/cloudflared.deb"
    log "Downloading cloudflared ($arch)"
    curl -fsSL "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-$arch.deb" -o "$deb"
    dpkg -i "$deb" >/dev/null
  fi
  mkdir -p "$ETC_DIR" "$UNIT_DIR"
  printf 'TUNNEL_TOKEN=%s\n' "$TUNNEL_TOKEN" | write_if_changed "$CF_ENV_FILE" 0600 || true
  chmod 0600 "$CF_ENV_FILE"
  if [ "$NO_SYSTEMD" -eq 0 ]; then
    chown "$SERVICE_USER:$SERVICE_USER" "$CF_ENV_FILE"
  fi
  if print_cloudflared_unit | write_if_changed "$UNIT_DIR/cloudflared.service" 0644; then
    log "Wrote cloudflared.service"
    sysctl_do daemon-reload
  fi
  sysctl_do enable --now cloudflared.service
}

wait_for_health() {
  [ "$NO_SYSTEMD" -eq 0 ] || return 0
  local port
  port="$(env_value GRIDHAVEN_PORT)"
  port="${port:-$PORT}"
  log "Waiting for http://127.0.0.1:$port/api/health"
  for _ in $(seq 1 30); do
    if curl -fsS "http://127.0.0.1:$port/api/health" >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done
  warn "service did not answer within 30 s; check: journalctl -u gridhaven -n 50"
  return 1
}

prune_releases() {
  local keep=2 target dir n=0
  target="$(readlink -f "$CURRENT" 2>/dev/null || true)"
  while IFS= read -r dir; do
    n=$((n + 1))
    [ "$n" -gt "$keep" ] || continue
    [ "$(readlink -f "$dir")" != "$target" ] || continue
    log "Pruning old release $(basename "$dir")"
    rm -rf "$dir"
  done < <(find "$RELEASES" -mindepth 1 -maxdepth 1 -type d -printf '%T@ %p\n' 2>/dev/null | sort -rn | cut -d' ' -f2-)
}

first_address() {
  local addr=""
  addr="$(hostname -I 2>/dev/null | awk '{print $1}')" || true
  printf '%s' "${addr:-localhost}"
}

do_install() {
  check_os
  check_root
  install_apt_packages
  ensure_user_and_dirs
  ensure_python
  fetch_tarball
  extract_release
  install_package
  repoint_current
  ensure_env_file
  if [ "$NO_SYSTEMD" -eq 0 ]; then
    chown -R "$SERVICE_USER:$SERVICE_USER" "$DATA_DIR"
  fi
  run_migrate
  install_service
  ensure_tunnel
  prune_releases
  if [ "$NO_SYSTEMD" -eq 1 ]; then
    log "Installed $RELEASE_VERSION into $PREFIX (systemd skipped)"
    return 0
  fi
  if wait_for_health; then
    log "Gridhaven is running: http://$(first_address):$(env_value GRIDHAVEN_PORT)"
    cat <<EOF

Next steps:
  1. Open the URL above and create the admin account.
  2. Config: $ENV_FILE   Data: $DATA_DIR
  3. Logs: journalctl -u gridhaven -f
  4. Update later: install.sh update
EOF
  fi
}

do_update() {
  check_os
  check_root
  if [ ! -d "$RELEASES" ] || [ ! -f "$ENV_FILE" ]; then
    die 1 "no installation under $PREFIX; run install first"
  fi
  ensure_python
  fetch_tarball
  extract_release
  install_package
  repoint_current
  run_migrate
  sysctl_do restart gridhaven.service
  prune_releases
  wait_for_health || true
  log "Updated to $RELEASE_VERSION"
}

do_uninstall() {
  check_root
  local unit
  for unit in cloudflared gridhaven; do
    if [ "$NO_SYSTEMD" -eq 0 ]; then
      systemctl disable --now "$unit.service" >/dev/null 2>&1 || true
    fi
    rm -f "$UNIT_DIR/$unit.service"
  done
  sysctl_do daemon-reload
  if [ "$PURGE" -eq 1 ]; then
    rm -rf "$PREFIX" "$DATA_DIR" "$ETC_DIR"
    if [ "$NO_SYSTEMD" -eq 0 ]; then
      userdel "$SERVICE_USER" 2>/dev/null || true
    fi
    log "Removed $PREFIX, $DATA_DIR and $ETC_DIR"
  else
    # Data and config live under the prefix with --no-systemd; keep them.
    rm -rf "$RELEASES" "$VENV" "${PREFIX:?}/python" "${PREFIX:?}/bin" "$CURRENT" "$CURRENT.new"
    rmdir "$PREFIX" 2>/dev/null || true
    log "Removed services and program files; kept $DATA_DIR and $ETC_DIR (use --purge to delete)"
  fi
}

case "$CMD" in
  install) do_install ;;
  update) do_update ;;
  uninstall) do_uninstall ;;
esac
