#!/bin/sh
# Gridhaven agent installer.
# Usage: install.sh [install|uninstall|print-unit] --url URL (--token gha_... | --key ghk_...)
#                   [--name NAME] [--tags a,b] [--interval SECONDS] [--no-systemd] [--self-update]
set -eu

PREFIX="${GRIDHAVEN_AGENT_PREFIX:-/opt/gridhaven-agent}"
ENV_FILE="${GRIDHAVEN_AGENT_ENV_FILE:-/etc/gridhaven-agent.env}"
STATE_DIR="${GRIDHAVEN_AGENT_STATE_DIR:-/var/lib/gridhaven-agent}"
UNIT_DIR="${GRIDHAVEN_AGENT_UNIT_DIR:-/etc/systemd/system}"
NO_ROOT="${GRIDHAVEN_AGENT_NO_ROOT:-0}"
SVC_USER=gridhaven-agent
UNIT_NAME=gridhaven-agent.service

CMD=install
URL=""
TOKEN=""
KEY=""
NAME=""
TAGS=""
INTERVAL=""
SYSTEMD=1
SELF_UPDATE=0
WORK=""
NODE_BIN=""

log() { printf '%s\n' "$*"; }
err() { printf 'error: %s\n' "$*" >&2; }
die() {
  code="$1"
  shift
  err "$*"
  exit "$code"
}

cleanup() {
  if [ -n "$WORK" ]; then rm -rf "$WORK"; fi
}
trap cleanup EXIT

usage() {
  cat <<'USAGE'
Usage: install.sh [install|uninstall|print-unit] --url URL (--token gha_... | --key ghk_...)
                  [--name NAME] [--tags a,b] [--interval SECONDS] [--no-systemd]
                  [--self-update]
  --self-update  let the agent replace its own bundle when the main station offers a newer one
Running install again without --token or --key upgrades the bundle and keeps the settings.
USAGE
}

while [ $# -gt 0 ]; do
  case "$1" in
    install | uninstall | print-unit)
      CMD="$1"
      shift
      ;;
    --url | --token | --key | --name | --tags | --interval)
      [ $# -ge 2 ] || die 2 "$1 needs a value"
      case "$1" in
        --url) URL="$2" ;;
        --token) TOKEN="$2" ;;
        --key) KEY="$2" ;;
        --name) NAME="$2" ;;
        --tags) TAGS="$2" ;;
        --interval) INTERVAL="$2" ;;
      esac
      shift 2
      ;;
    --no-systemd)
      SYSTEMD=0
      shift
      ;;
    --self-update)
      SELF_UPDATE=1
      shift
      ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      usage >&2
      die 2 "unknown argument: $1"
      ;;
  esac
done

NL='
'

# Values go into a single-quoted env file, so they may hold neither quotes nor newlines.
check_value() {
  case "$2" in
    *"'"* | *"$NL"*) die 2 "$1 must not contain quotes or newlines" ;;
  esac
}

# Single-quote a value for the env file.
quote() { printf "'%s'" "$1"; }

validate_args() {
  have_creds=0
  if [ -n "$TOKEN" ] || [ -n "$KEY" ]; then have_creds=1; fi
  if [ -n "$TOKEN" ] && [ -n "$KEY" ]; then die 2 "give --token or --key, not both"; fi
  if [ -n "$URL" ]; then
    case "$URL" in
      http://?* | https://?*) ;;
      *) die 2 "--url must start with http:// or https://" ;;
    esac
    URL="${URL%/}"
  fi
  if [ -n "$TOKEN" ]; then
    case "$TOKEN" in gha_?*) ;; *) die 2 "--token must start with gha_" ;; esac
  fi
  if [ -n "$KEY" ]; then
    case "$KEY" in ghk_?*) ;; *) die 2 "--key must start with ghk_" ;; esac
  fi
  if [ -n "$INTERVAL" ]; then
    case "$INTERVAL" in
      *[!0-9]*) die 2 "--interval must be a number of seconds" ;;
    esac
  fi
  check_value url "$URL"
  check_value token "$TOKEN"
  check_value key "$KEY"
  check_value name "$NAME"
  check_value tags "$TAGS"
  if [ "$CMD" = install ]; then
    if [ "$have_creds" -eq 1 ] && [ -z "$URL" ]; then die 2 "--url is required"; fi
    if [ "$have_creds" -eq 0 ] && [ ! -f "$ENV_FILE" ]; then
      die 2 "first install needs --url and --token (or --key)"
    fi
  fi
}

require_root() {
  if [ "$NO_ROOT" = 1 ]; then return 0; fi
  [ "$(id -u)" -eq 0 ] || die 5 "run as root (for example: curl ... | sudo sh -s -- ...)"
}

node_hint() {
  cat >&2 <<'HINT'
Install Node.js 22 from NodeSource (https://github.com/nodesource/distributions)
or from your distribution, then run this installer again. For example on Debian or Ubuntu:
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs
HINT
}

find_node() {
  NODE_BIN="$(command -v node 2>/dev/null || true)"
  if [ -z "$NODE_BIN" ]; then
    err "Node.js 22 or newer is required but node was not found"
    node_hint
    exit 3
  fi
  ver="$("$NODE_BIN" -v 2>/dev/null || true)"
  major="${ver#v}"
  major="${major%%.*}"
  case "$major" in
    '' | *[!0-9]*) die 3 "cannot read the Node.js version (got '$ver')" ;;
  esac
  if [ "$major" -lt 22 ]; then
    err "Node.js 22 or newer is required, found $ver"
    node_hint
    exit 3
  fi
}

fetch() {
  # fetch URL DEST
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL --retry 2 -o "$2" "$1"
  elif command -v wget >/dev/null 2>&1; then
    wget -q -O "$2" "$1"
  else
    err "curl or wget is required"
    return 1
  fi
}

install_bundle() {
  WORK="$(mktemp -d)"
  fetch "$URL/agent/gridhaven-agent.mjs" "$WORK/bundle.mjs" || die 4 "download failed: $URL/agent/gridhaven-agent.mjs"
  fetch "$URL/agent/gridhaven-agent.mjs.sha256" "$WORK/bundle.sha256" || die 4 "download failed: $URL/agent/gridhaven-agent.mjs.sha256"
  want="$(head -n 1 "$WORK/bundle.sha256" | cut -d' ' -f1)"
  got="$(sha256sum "$WORK/bundle.mjs" | cut -d' ' -f1)"
  case "$want" in
    '' | *[!0-9a-f]*) die 4 "checksum file is not a sha256" ;;
  esac
  [ "$want" = "$got" ] || die 4 "sha256 mismatch: expected $want, got $got"
  mkdir -p "$PREFIX"
  tmp="$(mktemp "$PREFIX/.gridhaven-agent.XXXXXX")"
  cat "$WORK/bundle.mjs" >"$tmp"
  chmod 0755 "$tmp"
  mv -f "$tmp" "$PREFIX/gridhaven-agent.mjs"
  log "Installed $PREFIX/gridhaven-agent.mjs"
}

ensure_user() {
  if [ "$NO_ROOT" = 1 ]; then return 0; fi
  if id "$SVC_USER" >/dev/null 2>&1; then return 0; fi
  nologin="$(command -v nologin 2>/dev/null || echo /usr/sbin/nologin)"
  if command -v useradd >/dev/null 2>&1; then
    useradd --system --user-group --no-create-home --home-dir /nonexistent --shell "$nologin" "$SVC_USER"
  elif command -v adduser >/dev/null 2>&1; then
    adduser --system --group --no-create-home --home /nonexistent --shell "$nologin" "$SVC_USER"
  else
    die 1 "cannot create user $SVC_USER (no useradd or adduser)"
  fi
}

write_env() {
  if [ -z "$TOKEN" ] && [ -z "$KEY" ]; then return 0; fi
  if [ -z "$NAME" ]; then NAME="$(hostname 2>/dev/null || echo agent)"; fi
  envdir="$(dirname "$ENV_FILE")"
  mkdir -p "$envdir"
  tmp="$(mktemp "$envdir/.gridhaven-agent.env.XXXXXX")"
  chmod 0600 "$tmp"
  {
    echo "# Gridhaven agent settings. Written by install.sh."
    echo "GRIDHAVEN_URL=$(quote "$URL")"
    if [ -n "$TOKEN" ]; then
      echo "GRIDHAVEN_AGENT_TOKEN=$(quote "$TOKEN")"
    else
      echo "GRIDHAVEN_ENROLMENT_KEY=$(quote "$KEY")"
    fi
    echo "AGENT_NAME=$(quote "$NAME")"
    echo "AGENT_TAGS=$(quote "$TAGS")"
    echo "GRIDHAVEN_INTERVAL=$(quote "${INTERVAL:-30}")"
    if [ "$SELF_UPDATE" -eq 1 ]; then echo "GRIDHAVEN_SELF_UPDATE=1"; fi
  } >"$tmp"
  if [ "$NO_ROOT" != 1 ]; then chown "root:$SVC_USER" "$tmp"; fi
  chmod 0640 "$tmp"
  mv -f "$tmp" "$ENV_FILE"
  log "Wrote $ENV_FILE"
}

# With --self-update the service user owns the bundle and its folder so it can swap the bundle in.
ensure_self_update() {
  if [ "$SELF_UPDATE" -ne 1 ]; then return 0; fi
  if [ "$NO_ROOT" != 1 ]; then
    chown "$SVC_USER:$SVC_USER" "$PREFIX" "$PREFIX/gridhaven-agent.mjs"
  fi
  if [ -f "$ENV_FILE" ] && ! grep -q '^GRIDHAVEN_SELF_UPDATE=' "$ENV_FILE"; then
    echo "GRIDHAVEN_SELF_UPDATE=1" >>"$ENV_FILE"
  fi
  log "Self-update is on: $SVC_USER owns $PREFIX"
}

ensure_state() {
  mkdir -p "$STATE_DIR"
  chmod 0750 "$STATE_DIR"
  if [ "$NO_ROOT" != 1 ]; then chown "$SVC_USER:$SVC_USER" "$STATE_DIR"; fi
}

print_unit() {
  node_path="${NODE_BIN:-$(command -v node 2>/dev/null || echo /usr/bin/node)}"
  RW_EXTRA=""
  if [ "$SELF_UPDATE" -eq 1 ]; then RW_EXTRA=" $PREFIX"; fi
  cat <<UNIT
[Unit]
Description=Gridhaven agent
After=network-online.target
Wants=network-online.target

[Service]
User=$SVC_USER
# To report Docker containers, add: SupplementaryGroups=docker
ExecStart=$node_path $PREFIX/gridhaven-agent.mjs --env-file $ENV_FILE --state-dir $STATE_DIR
Restart=on-failure
RestartSec=5
StateDirectory=gridhaven-agent
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
ReadWritePaths=$STATE_DIR$RW_EXTRA
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectKernelLogs=yes
ProtectControlGroups=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
RestrictNamespaces=yes
LockPersonality=yes
CapabilityBoundingSet=
SystemCallArchitectures=native

[Install]
WantedBy=multi-user.target
UNIT
}

run_doctor() {
  log "Running doctor as $SVC_USER"
  if command -v runuser >/dev/null 2>&1; then
    runuser -u "$SVC_USER" -- "$NODE_BIN" "$PREFIX/gridhaven-agent.mjs" doctor --env-file "$ENV_FILE" --state-dir "$STATE_DIR" ||
      err "doctor reported problems (see above); the service keeps retrying"
  else
    su -s /bin/sh "$SVC_USER" -c "\"\$0\" \"\$@\"" "$NODE_BIN" "$PREFIX/gridhaven-agent.mjs" doctor --env-file "$ENV_FILE" --state-dir "$STATE_DIR" ||
      err "doctor reported problems (see above); the service keeps retrying"
  fi
}

do_install() {
  require_root
  find_node
  if [ -z "$URL" ]; then
    # Upgrade: read the URL from the existing env file.
    URL="$(sed -n "s/^GRIDHAVEN_URL='\\(.*\\)'\$/\\1/p" "$ENV_FILE" | head -n 1)"
    [ -n "$URL" ] || die 2 "no --url given and none found in $ENV_FILE"
  fi
  ensure_user
  install_bundle
  write_env
  ensure_self_update
  ensure_state
  mkdir -p "$UNIT_DIR"
  print_unit >"$UNIT_DIR/$UNIT_NAME"
  if [ "$SYSTEMD" -eq 0 ]; then
    log "Wrote $UNIT_DIR/$UNIT_NAME (not enabled: --no-systemd)"
    return 0
  fi
  command -v systemctl >/dev/null 2>&1 || die 1 "systemctl not found; use --no-systemd to only write files"
  systemctl daemon-reload
  systemctl enable --now "$UNIT_NAME"
  run_doctor
  log "Done. Logs: journalctl -u $UNIT_NAME -f"
}

do_uninstall() {
  require_root
  have_systemctl=0
  if [ "$SYSTEMD" -eq 1 ] && command -v systemctl >/dev/null 2>&1; then have_systemctl=1; fi
  if [ "$have_systemctl" -eq 1 ]; then
    systemctl disable --now "$UNIT_NAME" >/dev/null 2>&1 || true
  fi
  rm -f "$UNIT_DIR/$UNIT_NAME" "$PREFIX/gridhaven-agent.mjs"
  rmdir "$PREFIX" 2>/dev/null || true
  if [ "$have_systemctl" -eq 1 ]; then
    systemctl daemon-reload || true
  fi
  log "Removed the service and $PREFIX/gridhaven-agent.mjs."
  log "Kept $ENV_FILE and $STATE_DIR. To purge them too:"
  log "  rm -rf '$ENV_FILE' '$STATE_DIR' && userdel $SVC_USER"
}

validate_args
case "$CMD" in
  install) do_install ;;
  uninstall) do_uninstall ;;
  print-unit) print_unit ;;
esac
