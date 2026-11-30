#!/usr/bin/env bash
# Create (or update) an unprivileged Debian LXC on a Proxmox VE host and install Gridhaven in it
# by running scripts/install.sh inside the container. Run as root on the PVE host.
set -euo pipefail

DEFAULT_INSTALLER="https://raw.githubusercontent.com/gridhaven/gridhaven/main/scripts/install.sh"

die() {
  local code="$1"
  shift
  printf 'error: %s\n' "$*" >&2
  exit "$code"
}

log() {
  printf '==> %s\n' "$*"
}

usage() {
  cat <<'USAGE'
Usage: proxmox-lxc.sh [create|update|print-config] [options]

Commands:
  create        Create the container if needed and install Gridhaven in it (default)
  update        Upgrade Gridhaven inside an existing container (needs --ctid)
  print-config  Print the resolved settings and exit

Options (each also settable through the env var in brackets):
  --ctid N               Container ID, default: next free id        [GH_CTID]
  --hostname H           Container hostname, default gridhaven      [GH_HOSTNAME]
  --storage S            Rootfs storage, default local-lvm          [GH_STORAGE]
  --template-storage S   Template storage, default local            [GH_TEMPLATE_STORAGE]
  --bridge B             Network bridge, default vmbr0              [GH_BRIDGE]
  --ip CIDR|dhcp         Address, default dhcp                      [GH_IP]
  --gateway G            Gateway for a static address               [GH_GATEWAY]
  --cores N              CPU cores, default 2
  --memory MB            Memory in MB, default 1024
  --disk GB              Root disk in GB, default 8
  --debian 12|13         Debian release, default 12                 [GH_DEBIAN]
  --version X            Gridhaven release, passed to install.sh
  --port N               HTTP port, passed to install.sh (default 8080)
  --tunnel-token T       Cloudflare tunnel token                    [CF_TUNNEL_TOKEN]
  --installer PATH|URL   install.sh to run inside the container     [GH_INSTALLER]
  -y, --yes              Non-interactive: use flags and defaults
  -h, --help             Show this help

Other env: GH_WAIT_SECS (network wait, default 60), GH_SKIP_ROOT_CHECK=1 (tests).
Exit codes: 0 ok, 2 bad usage, 3 not a Proxmox VE host or not root.
USAGE
}

CMD=create
CTID="${GH_CTID:-}"
HOSTNAME_CT="${GH_HOSTNAME:-gridhaven}"
STORAGE="${GH_STORAGE:-local-lvm}"
TEMPLATE_STORAGE="${GH_TEMPLATE_STORAGE:-local}"
BRIDGE="${GH_BRIDGE:-vmbr0}"
IP="${GH_IP:-dhcp}"
GATEWAY="${GH_GATEWAY:-}"
CORES=2
MEMORY=1024
DISK=8
DEBIAN="${GH_DEBIAN:-12}"
VERSION=""
PORT=""
TOKEN="${CF_TUNNEL_TOKEN:-}"
INSTALLER="${GH_INSTALLER:-$DEFAULT_INSTALLER}"
YES=0

if [ $# -gt 0 ]; then
  case "$1" in
    create | update | print-config)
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
    --ctid) need_arg "$@"; CTID="$2"; shift 2 ;;
    --hostname) need_arg "$@"; HOSTNAME_CT="$2"; shift 2 ;;
    --storage) need_arg "$@"; STORAGE="$2"; shift 2 ;;
    --template-storage) need_arg "$@"; TEMPLATE_STORAGE="$2"; shift 2 ;;
    --bridge) need_arg "$@"; BRIDGE="$2"; shift 2 ;;
    --ip) need_arg "$@"; IP="$2"; shift 2 ;;
    --gateway) need_arg "$@"; GATEWAY="$2"; shift 2 ;;
    --cores) need_arg "$@"; CORES="$2"; shift 2 ;;
    --memory) need_arg "$@"; MEMORY="$2"; shift 2 ;;
    --disk) need_arg "$@"; DISK="$2"; shift 2 ;;
    --debian) need_arg "$@"; DEBIAN="$2"; shift 2 ;;
    --version) need_arg "$@"; VERSION="$2"; shift 2 ;;
    --port) need_arg "$@"; PORT="$2"; shift 2 ;;
    --tunnel-token) need_arg "$@"; TOKEN="$2"; shift 2 ;;
    --installer) need_arg "$@"; INSTALLER="$2"; shift 2 ;;
    -y | --yes) YES=1; shift ;;
    -h | --help) usage; exit 0 ;;
    *)
      usage >&2
      die 2 "unknown option: $1"
      ;;
  esac
done

is_num() {
  case "$1" in
    '' | *[!0-9]*) return 1 ;;
    *) return 0 ;;
  esac
}

validate() {
  if [ -n "$CTID" ]; then is_num "$CTID" || die 2 "--ctid must be a number"; fi
  is_num "$CORES" || die 2 "--cores must be a number"
  is_num "$MEMORY" || die 2 "--memory must be a number"
  is_num "$DISK" || die 2 "--disk must be a number"
  if [ -n "$PORT" ]; then is_num "$PORT" || die 2 "--port must be a number"; fi
  case "$DEBIAN" in
    12 | 13) ;;
    *) die 2 "--debian must be 12 or 13" ;;
  esac
  case "$IP" in
    dhcp | */*) ;;
    *) die 2 "--ip must be dhcp or CIDR (for example 192.168.1.50/24)" ;;
  esac
}

mask() {
  if [ -n "$TOKEN" ]; then printf '***'; else printf '(none)'; fi
}

next_id() {
  pvesh get /cluster/nextid
}

print_config() {
  local id="$CTID"
  if [ -z "$id" ]; then
    if command -v pvesh >/dev/null 2>&1; then
      id="$(next_id)"
    else
      id="(next free)"
    fi
  fi
  cat <<CONF
ctid:              $id
hostname:          $HOSTNAME_CT
storage:           $STORAGE
template-storage:  $TEMPLATE_STORAGE
bridge:            $BRIDGE
ip:                $IP
gateway:           ${GATEWAY:-(none)}
cores:             $CORES
memory:            $MEMORY
disk:              $DISK
debian:            $DEBIAN
version:           ${VERSION:-latest}
port:              ${PORT:-8080}
tunnel-token:      $(mask)
installer:         $INSTALLER
CONF
}

validate

if [ "$CMD" = print-config ]; then
  print_config
  exit 0
fi

command -v pct >/dev/null 2>&1 || die 3 "pct not found: run this on a Proxmox VE host"
if [ "${GH_SKIP_ROOT_CHECK:-0}" != 1 ] && [ "$(id -u)" -ne 0 ]; then
  die 3 "must run as root"
fi

ask() {
  # ask VAR "label": keep the current value on an empty answer.
  local var="$1" label="$2" answer
  read -r -p "$label [${!var}]: " answer || answer=""
  if [ -n "$answer" ]; then
    printf -v "$var" '%s' "$answer"
  fi
}

if [ "$YES" -ne 1 ] && [ -t 0 ]; then
  if [ "$CMD" = create ]; then
    [ -n "$CTID" ] || CTID="$(next_id)"
    ask CTID "Container ID"
    ask STORAGE "Rootfs storage"
    ask BRIDGE "Bridge"
    ask CORES "Cores"
    ask MEMORY "Memory (MB)"
    ask DISK "Disk (GB)"
    validate
  fi
fi

pct_exec() {
  pct exec "$CTID" -- "$@"
}

ct_exists() {
  pct status "$CTID" >/dev/null 2>&1
}

ct_hostname() {
  pct config "$CTID" | awk '/^hostname:/ { print $2 }'
}

resolve_template() {
  local arch=amd64 name
  case "$(uname -m)" in
    aarch64 | arm64) arch=arm64 ;;
  esac
  pveam update >/dev/null || log "pveam update failed; using the cached template list"
  name="$(pveam available --section system |
    awk '{ print $2 }' |
    grep -E "^debian-${DEBIAN}-standard_.*_${arch}\.tar\.zst$" |
    sort -V | tail -n 1 || true)"
  [ -n "$name" ] || die 1 "no debian-$DEBIAN-standard template found for $arch"
  if ! pveam list "$TEMPLATE_STORAGE" | grep -qF "$name"; then
    log "Downloading $name"
    pveam download "$TEMPLATE_STORAGE" "$name"
  fi
  TEMPLATE="$TEMPLATE_STORAGE:vztmpl/$name"
}

create_ct() {
  local net="name=eth0,bridge=$BRIDGE,ip=$IP"
  if [ -n "$GATEWAY" ] && [ "$IP" != dhcp ]; then
    net="$net,gw=$GATEWAY"
  fi
  resolve_template
  log "Creating container $CTID ($HOSTNAME_CT)"
  pct create "$CTID" "$TEMPLATE" --unprivileged 1 --features nesting=1 \
    --hostname "$HOSTNAME_CT" --cores "$CORES" --memory "$MEMORY" --swap 512 \
    --rootfs "$STORAGE:$DISK" --net0 "$net" --onboot 1 --start 1 --tags gridhaven
}

ensure_running() {
  if pct status "$CTID" | grep -q stopped; then
    log "Starting container $CTID"
    pct start "$CTID"
  fi
}

wait_network() {
  local limit="${GH_WAIT_SECS:-60}" waited=0
  log "Waiting for network in container $CTID"
  until pct_exec getent hosts deb.debian.org >/dev/null 2>&1; do
    if [ "$waited" -ge "$limit" ]; then
      die 1 "container $CTID has no network after ${limit}s"
    fi
    sleep 2
    waited=$((waited + 2))
  done
}

# run_installer <install|update>: get install.sh into the container and run it.
run_installer() {
  local action="$1"
  local -a args=("$action")
  [ -z "$VERSION" ] || args+=(--version "$VERSION")
  if [ "$action" = install ] && [ -n "$PORT" ]; then
    args+=(--port "$PORT")
  fi
  log "Installing prerequisites in container $CTID"
  pct_exec apt-get update -qq
  pct_exec apt-get install -y -qq curl ca-certificates
  if [ -f "$INSTALLER" ]; then
    pct push "$CTID" "$INSTALLER" /root/install.sh --perms 0755
  else
    pct_exec curl -fsSL "$INSTALLER" -o /root/install.sh
  fi
  log "Running install.sh $action${TOKEN:+ (tunnel token: ***)}"
  if [ -n "$TOKEN" ]; then
    pct_exec env "CF_TUNNEL_TOKEN=$TOKEN" bash /root/install.sh "${args[@]}"
  else
    pct_exec bash /root/install.sh "${args[@]}"
  fi
}

report_url() {
  local ip
  ip="$(pct_exec hostname -I | awk '{ print $1 }')"
  log "Gridhaven is running at http://${ip:-<container-ip>}:${PORT:-8080}"
}

case "$CMD" in
  create)
    [ -n "$CTID" ] || CTID="$(next_id)"
    if ct_exists; then
      existing="$(ct_hostname)"
      [ "$existing" = "$HOSTNAME_CT" ] ||
        die 2 "CTID $CTID in use by '$existing', not '$HOSTNAME_CT'"
      log "Container $CTID already exists; continuing"
      ensure_running
    else
      create_ct
    fi
    wait_network
    run_installer install
    report_url
    ;;
  update)
    [ -n "$CTID" ] || die 2 "update needs --ctid"
    ct_exists || die 2 "container $CTID does not exist"
    ensure_running
    wait_network
    run_installer update
    log "Container $CTID updated"
    ;;
esac
