#!/usr/bin/env bash
# Offline harness for scripts/proxmox-lxc.sh: stub pct, pveam, pvesm and pvesh on PATH.
# Each stub appends its argv to $STUB_LOG; behaviour is steered by STUB_* variables.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SCRIPT="$ROOT/scripts/proxmox-lxc.sh"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

PASS=0
fail() {
  echo "FAIL: $*" >&2
  exit 1
}
ok() {
  PASS=$((PASS + 1))
  echo "ok - $*"
}

BIN="$WORK/bin"
mkdir -p "$BIN"
export STUB_LOG="$WORK/log"
export GH_SKIP_ROOT_CHECK=1
export GH_WAIT_SECS=2

cat >"$BIN/pct" <<'STUB'
#!/usr/bin/env bash
echo "pct $*" >>"$STUB_LOG"
case "$1" in
  status)
    [ "${STUB_CT_EXISTS:-0}" = 1 ] || exit 2
    echo "status: running"
    ;;
  config) echo "hostname: ${STUB_CT_HOSTNAME:-gridhaven}" ;;
  exec)
    shift 2
    [ "$1" = -- ] && shift
    if [ "$1" = hostname ]; then echo "10.0.0.7 fd00::1"; fi
    ;;
esac
exit 0
STUB
cat >"$BIN/pveam" <<'STUB'
#!/usr/bin/env bash
echo "pveam $*" >>"$STUB_LOG"
case "$1" in
  available)
    cat <<'LIST'
system          debian-12-standard_12.2-1_amd64.tar.zst
system          debian-12-standard_12.7-1_amd64.tar.zst
system          debian-12-standard_12.7-1_arm64.tar.zst
system          debian-13-standard_13.1-1_amd64.tar.zst
system          ubuntu-24.04-standard_24.04-2_amd64.tar.zst
LIST
    ;;
  list)
    [ -z "${STUB_TEMPLATE_PRESENT:-}" ] || echo "local:vztmpl/$STUB_TEMPLATE_PRESENT  120MB"
    ;;
esac
exit 0
STUB
cat >"$BIN/pvesm" <<'STUB'
#!/usr/bin/env bash
echo "pvesm $*" >>"$STUB_LOG"
STUB
cat >"$BIN/pvesh" <<'STUB'
#!/usr/bin/env bash
echo "pvesh $*" >>"$STUB_LOG"
echo 100
STUB
chmod +x "$BIN"/*
export PATH="$BIN:$PATH"

# run <args...>: sets RC, OUT (stdout+stderr), clears the log.
run() {
  : >"$STUB_LOG"
  RC=0
  OUT="$("$SCRIPT" "$@" 2>&1)" || RC=$?
}
expect_rc() {
  local want="$1" msg="$2"
  [ "$RC" -eq "$want" ] || fail "$msg: want exit $want, got $RC ($OUT)"
  ok "$msg"
}
log_has() {
  grep -qF -- "$1" "$STUB_LOG" || fail "log lacks: $1 (log: $(cat "$STUB_LOG"))"
}
log_lacks() {
  ! grep -qF -- "$1" "$STUB_LOG" || fail "log has unexpected: $1"
}

# 2. usage errors
run --help
expect_rc 0 "--help exits 0"
run --bogus
expect_rc 2 "unknown option exits 2"
run create --yes --ctid abc
expect_rc 2 "non-numeric ctid exits 2"
run create --yes --debian 11
expect_rc 2 "debian 11 exits 2"
run create --yes --cores x
expect_rc 2 "non-numeric cores exits 2"

# 3. no pct on PATH
NOPCT="$WORK/nopct"
mkdir -p "$NOPCT"
for t in bash env awk grep sort tail sed cat id uname dirname mktemp rm; do
  src="$(command -v "$t")" && ln -s "$src" "$NOPCT/$t"
done
RC=0
OUT="$(PATH="$NOPCT" "$SCRIPT" create --yes --ctid 120 2>&1)" || RC=$?
expect_rc 3 "missing pct exits 3"

# 4. create
run create --yes --ctid 120 --storage fast --bridge vmbr1 --cores 4 --memory 2048 --disk 16
expect_rc 0 "create exits 0"
log_has "pct create 120"
for want in "--unprivileged 1" "--rootfs fast:16" "bridge=vmbr1" "--cores 4" "--memory 2048" \
  "debian-12-standard_12.7-1_amd64.tar.zst" "--tags gridhaven" "--onboot 1"; do
  grep "^pct create 120" "$STUB_LOG" | grep -qF -- "$want" || fail "pct create lacks: $want"
done
ok "pct create carries the requested settings"
log_has "pct exec 120 -- bash /root/install.sh install"
log_has "pveam download local debian-12-standard_12.7-1_amd64.tar.zst"
case "$OUT" in *http://10.0.0.7:8080*) ok "prints the URL" ;; *) fail "no URL in output: $OUT" ;; esac

# static address and gateway
run create --yes --ctid 120 --ip 192.168.1.50/24 --gateway 192.168.1.1 --port 9000 --version 1.2.3
expect_rc 0 "static ip create exits 0"
grep "^pct create" "$STUB_LOG" | grep -qF "ip=192.168.1.50/24,gw=192.168.1.1" || fail "static net0 missing"
log_has "install --version 1.2.3 --port 9000"
case "$OUT" in *:9000*) ok "URL uses the port" ;; *) fail "port missing from URL" ;; esac

# default ctid from pvesh
run create --yes
expect_rc 0 "create with default ctid exits 0"
log_has "pvesh get /cluster/nextid"
log_has "pct create 100"

# 5. debian 13
run create --yes --ctid 120 --debian 13
expect_rc 0 "debian 13 exits 0"
log_has "debian-13-standard_13.1-1_amd64.tar.zst"
log_lacks "debian-12-standard"

# 6. template already present
STUB_TEMPLATE_PRESENT="debian-12-standard_12.7-1_amd64.tar.zst" run create --yes --ctid 120
expect_rc 0 "create with cached template exits 0"
log_lacks "pveam download"

# local installer is pushed
printf '#!/bin/sh\n' >"$WORK/install.sh"
run create --yes --ctid 120 --installer "$WORK/install.sh"
expect_rc 0 "local installer exits 0"
log_has "pct push 120 $WORK/install.sh /root/install.sh"
run create --yes --ctid 120
log_has "curl -fsSL https://raw.githubusercontent.com/"
ok "remote installer is fetched inside the container"

# 7. idempotent re-run
STUB_CT_EXISTS=1 run create --yes --ctid 120
expect_rc 0 "re-run with the same hostname exits 0"
log_lacks "pct create"
log_lacks "pveam download"
log_has "pct exec 120 -- bash /root/install.sh install"
STUB_CT_EXISTS=1 STUB_CT_HOSTNAME=other run create --yes --ctid 120
expect_rc 2 "re-run with another hostname exits 2"
log_lacks "pct create"

# 8. update
STUB_CT_EXISTS=1 run update --yes --ctid 120
expect_rc 0 "update exits 0"
log_has "pct exec 120 -- bash /root/install.sh update"
run update --yes --ctid 120
expect_rc 2 "update on a missing container exits 2"
run update --yes
expect_rc 2 "update without ctid exits 2"

# 9. token never printed, passed to pct exec env
STUB_CT_EXISTS=1 run create --yes --ctid 120 --tunnel-token secret123
expect_rc 0 "create with token exits 0"
case "$OUT" in *secret123*) fail "token leaked to output" ;; esac
log_has "env CF_TUNNEL_TOKEN=secret123 bash /root/install.sh install"
ok "token stays out of output and reaches pct exec env"
CF_TUNNEL_TOKEN=secret123 STUB_CT_EXISTS=1 run update --yes --ctid 120
case "$OUT" in *secret123*) fail "env token leaked to output" ;; esac
log_has "CF_TUNNEL_TOKEN=secret123"
ok "update passes the env token"

# 10. print-config
run print-config --ctid 120 --tunnel-token secret123
expect_rc 0 "print-config exits 0"
case "$OUT" in *secret123*) fail "print-config leaked the token" ;; esac
case "$OUT" in *'***'*) ok "print-config masks the token" ;; *) fail "no mask in: $OUT" ;; esac
log_lacks "pct "
log_lacks "pveam "

echo "$PASS checks passed"
