#!/usr/bin/env bash
# Offline tests for agent/packaging/install.sh: no root, no systemd, local http server.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/../.." && pwd)"
installer="$repo/agent/packaging/install.sh"
tmp="$(mktemp -d)"
server_pid=""
cleanup() {
  if [ -n "$server_pid" ]; then kill "$server_pid" 2>/dev/null || true; fi
  rm -rf "$tmp"
}
trap cleanup EXIT

fail() {
  echo "FAIL: $*" >&2
  exit 1
}

command -v node >/dev/null || fail "node is required"
command -v python3 >/dev/null || fail "python3 is required"

# A served tree: a tiny bundle with a matching checksum, so the test needs no build.
serve="$tmp/serve"
mkdir -p "$serve/agent"
printf '#!/usr/bin/env node\nconsole.log("agent");\n' >"$serve/agent/gridhaven-agent.mjs"
(cd "$serve/agent" && sha256sum gridhaven-agent.mjs >gridhaven-agent.mjs.sha256)

port="$(python3 -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])')"
(cd "$serve" && exec python3 -m http.server "$port" --bind 127.0.0.1 >/dev/null 2>&1) &
server_pid=$!
url="http://127.0.0.1:$port"
for _ in $(seq 1 50); do
  python3 -c "import urllib.request; urllib.request.urlopen('$url/agent/gridhaven-agent.mjs.sha256')" 2>/dev/null && break
  sleep 0.1
done

export GRIDHAVEN_AGENT_NO_ROOT=1
setup_env() {
  base="$1"
  export GRIDHAVEN_AGENT_PREFIX="$base/opt"
  export GRIDHAVEN_AGENT_ENV_FILE="$base/etc/agent.env"
  export GRIDHAVEN_AGENT_STATE_DIR="$base/state"
  export GRIDHAVEN_AGENT_UNIT_DIR="$base/units"
  mkdir -p "$base"
}

run() {
  # run <expected exit> <args...>: output lands in $out
  want="$1"
  shift
  set +e
  out="$(sh "$installer" "$@" 2>&1)"
  got=$?
  set -e
  [ "$got" -eq "$want" ] || fail "expected exit $want, got $got for: $* -- $out"
}

token="gha_testtoken1234567890"

# 1. happy path
setup_env "$tmp/a"
run 0 install --url "$url" --token "$token" --name vps-1 --tags a,b --no-systemd
case "$out" in *"$token"*) fail "token printed to stdout" ;; esac
bundle="$GRIDHAVEN_AGENT_PREFIX/gridhaven-agent.mjs"
[ -x "$bundle" ] || fail "bundle not installed executable"
cmp -s "$bundle" "$serve/agent/gridhaven-agent.mjs" || fail "bundle differs from served file"
[ "$(stat -c %a "$bundle")" = 755 ] || fail "bundle mode"
env_file="$GRIDHAVEN_AGENT_ENV_FILE"
[ "$(stat -c %a "$env_file")" = 640 ] || fail "env file mode $(stat -c %a "$env_file")"
grep -q "^AGENT_NAME='vps-1'$" "$env_file" || fail "AGENT_NAME missing"
grep -q "^AGENT_TAGS='a,b'$" "$env_file" || fail "AGENT_TAGS missing"
grep -q "^GRIDHAVEN_AGENT_TOKEN='$token'$" "$env_file" || fail "token missing"
grep -q "^GRIDHAVEN_URL='$url'$" "$env_file" || fail "url missing"
grep -q "^GRIDHAVEN_INTERVAL=" "$env_file" || fail "interval missing"
[ -d "$GRIDHAVEN_AGENT_STATE_DIR" ] || fail "state dir missing"
[ -f "$GRIDHAVEN_AGENT_UNIT_DIR/gridhaven-agent.service" ] || fail "unit not written"
[ -z "$(find "$GRIDHAVEN_AGENT_PREFIX" -name '.gridhaven-agent.*')" ] || fail "temp file left behind"

# 2. re-run without credentials keeps the env file
cp "$env_file" "$tmp/env.before"
run 0 install --no-systemd
cmp -s "$env_file" "$tmp/env.before" || fail "env file changed on upgrade"

# 3. uninstall removes the bundle, keeps env and state
run 0 uninstall --no-systemd
[ ! -e "$bundle" ] || fail "bundle still present after uninstall"
[ ! -e "$GRIDHAVEN_AGENT_UNIT_DIR/gridhaven-agent.service" ] || fail "unit still present"
[ -f "$env_file" ] || fail "env file removed by uninstall"
[ -d "$GRIDHAVEN_AGENT_STATE_DIR" ] || fail "state dir removed by uninstall"

# 4. print-unit carries every hardening line
run 0 print-unit
for line in \
  User=gridhaven-agent Restart=on-failure RestartSec=5 StateDirectory=gridhaven-agent \
  NoNewPrivileges=yes ProtectSystem=strict ProtectHome=yes \
  "ReadWritePaths=$GRIDHAVEN_AGENT_STATE_DIR" PrivateTmp=yes PrivateDevices=yes \
  ProtectKernelTunables=yes ProtectKernelModules=yes ProtectKernelLogs=yes \
  ProtectControlGroups=yes "RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX" \
  RestrictNamespaces=yes LockPersonality=yes "CapabilityBoundingSet=" \
  SystemCallArchitectures=native "SupplementaryGroups=docker" \
  "$GRIDHAVEN_AGENT_PREFIX/gridhaven-agent.mjs --env-file $GRIDHAVEN_AGENT_ENV_FILE --state-dir $GRIDHAVEN_AGENT_STATE_DIR"; do
  printf '%s\n' "$out" | grep -qF -- "$line" || fail "unit lacks: $line"
done
if printf '%s\n' "$out" | grep -q '^MemoryDenyWriteExecute'; then fail "unit sets MemoryDenyWriteExecute"; fi

# 5. wrong checksum: exit 4, no bundle
setup_env "$tmp/b"
printf '%064d  gridhaven-agent.mjs\n' 0 >"$serve/agent/gridhaven-agent.mjs.sha256"
run 4 install --url "$url" --token "$token" --no-systemd
[ ! -e "$GRIDHAVEN_AGENT_PREFIX/gridhaven-agent.mjs" ] || fail "bundle left after sha mismatch"
(cd "$serve/agent" && sha256sum gridhaven-agent.mjs >gridhaven-agent.mjs.sha256)

# 6. bad arguments: exit 2
setup_env "$tmp/c"
run 2 install --url "$url" --token "bad_token" --no-systemd
run 2 install --url "$url" --key "gha_wrongkind" --no-systemd
run 2 install --url "ftp://example.test" --token "$token" --no-systemd
run 2 install --url "$url" --no-systemd
run 2 install --url "$url" --token "gha_it'sbad" --no-systemd
[ ! -e "$GRIDHAVEN_AGENT_PREFIX/gridhaven-agent.mjs" ] || fail "bundle installed despite bad args"

# 7. enrolment key is accepted and written under its own name
run 0 install --url "$url" --key ghk_enrolkey123 --no-systemd
grep -q "^GRIDHAVEN_ENROLMENT_KEY='ghk_enrolkey123'$" "$GRIDHAVEN_AGENT_ENV_FILE" || fail "key missing"
if grep -q GRIDHAVEN_AGENT_TOKEN "$GRIDHAVEN_AGENT_ENV_FILE"; then fail "token key written for an enrolment key"; fi

# 8. Node 20 on PATH: exit 3
setup_env "$tmp/d"
fakebin="$tmp/fakebin"
mkdir -p "$fakebin"
printf '#!/bin/sh\necho v20.11.0\n' >"$fakebin/node"
chmod +x "$fakebin/node"
PATH="$fakebin:$PATH" run 3 install --url "$url" --token "$token" --no-systemd
[ ! -e "$GRIDHAVEN_AGENT_PREFIX/gridhaven-agent.mjs" ] || fail "bundle installed on old node"

# 9. not root: exit 5 (skipped when the tests themselves run as root)
if [ "$(id -u)" -ne 0 ]; then
  GRIDHAVEN_AGENT_NO_ROOT=0 run 5 install --url "$url" --token "$token" --no-systemd
fi

echo "agent install tests ok"
