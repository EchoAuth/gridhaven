#!/usr/bin/env bash
# Offline harness for scripts/install.sh: no root, no systemd, release tarball built locally.
# Needs a Python >= 3.12 (GRIDHAVEN_PYTHON, python3.12/3.13, or python3) and a pip index/cache
# for the backend's dependencies.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
INSTALL="$ROOT/scripts/install.sh"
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
assert() {
  local msg="$1"
  shift
  "$@" || fail "$msg"
  ok "$msg"
}

# A Python 3.12+ for the venv.
if [ -z "${GRIDHAVEN_PYTHON:-}" ]; then
  for cand in python3.13 python3.12 python3; do
    if command -v "$cand" >/dev/null 2>&1 &&
      "$cand" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 12) else 1)'; then
      GRIDHAVEN_PYTHON="$(command -v "$cand")"
      break
    fi
  done
fi
[ -n "${GRIDHAVEN_PYTHON:-}" ] || fail "no Python 3.12+ found; set GRIDHAVEN_PYTHON"
export GRIDHAVEN_PYTHON

# ---- the CLI surface needs nothing built -------------------------------------
"$INSTALL" --help >/dev/null || fail "--help should exit 0"
ok "--help exits 0"

rc=0
"$INSTALL" --bogus >/dev/null 2>&1 || rc=$?
[ "$rc" -eq 2 ] || fail "unknown option should exit 2, got $rc"
ok "unknown option exits 2"

printf 'ID=fedora\nVERSION_ID=40\n' >"$WORK/os-fedora"
rc=0
GRIDHAVEN_OS_RELEASE="$WORK/os-fedora" "$INSTALL" --no-systemd --prefix "$WORK/never" >/dev/null 2>&1 || rc=$?
[ "$rc" -eq 2 ] || fail "non-Debian should exit 2, got $rc"
[ ! -e "$WORK/never" ] || fail "non-Debian run must not touch the prefix"
ok "non-Debian os-release exits 2"

# The tests run on whatever distro CI has; install itself is exercised against a Debian stand-in.
printf 'ID=debian\nVERSION_ID=12\n' >"$WORK/os-debian"
export GRIDHAVEN_OS_RELEASE="$WORK/os-debian"

# ---- print-unit / print-env ---------------------------------------------------
unit="$("$INSTALL" print-unit)"
grep -q 'CAP_NET_RAW' <<<"$unit" || fail "unit lacks CAP_NET_RAW"
grep -q 'EnvironmentFile=' <<<"$unit" || fail "unit lacks EnvironmentFile"
grep -q 'NoNewPrivileges=yes' <<<"$unit" || fail "unit lacks NoNewPrivileges"
ok "print-unit has CAP_NET_RAW and EnvironmentFile"

# ---- build the release tarball -------------------------------------------------
VER_A="0.0.0-test"
VER_B="0.0.1-test"
bash "$ROOT/scripts/build-release.sh" "$VER_A" >"$WORK/build.log" 2>&1 || {
  cat "$WORK/build.log" >&2
  fail "build-release.sh failed"
}
TAR_A="$ROOT/dist/gridhaven-$VER_A.tar.gz"
assert "tarball built" test -f "$TAR_A"
(cd "$ROOT/dist" && sha256sum -c "gridhaven-$VER_A.tar.gz.sha256" >/dev/null) || fail "sha256 invalid"
ok "sha256 is valid"
listing="$(tar -tzf "$TAR_A")"
for p in backend/pyproject.toml backend/gridhaven/ static/ LICENSE .env.example VERSION; do
  grep -q "^gridhaven-$VER_A/$p" <<<"$listing" || fail "tarball lacks $p"
done
! grep -q '__pycache__' <<<"$listing" || fail "tarball contains __pycache__"
ok "tarball layout"

# A second release: same content, other version.
mkdir -p "$WORK/repack"
tar -xzf "$TAR_A" -C "$WORK/repack"
mv "$WORK/repack/gridhaven-$VER_A" "$WORK/repack/gridhaven-$VER_B"
printf '%s\n' "$VER_B" >"$WORK/repack/gridhaven-$VER_B/VERSION"
TAR_B="$WORK/gridhaven-$VER_B.tar.gz"
tar -C "$WORK/repack" -czf "$TAR_B" "gridhaven-$VER_B"

# ---- install -------------------------------------------------------------------
P="$WORK/prefix"
ENVF="$P/etc/gridhaven.env"
run() { "$INSTALL" "$@" --no-systemd --prefix "$P" 2>&1; }

run install --tarball "$TAR_A" >"$WORK/i1.log" || {
  cat "$WORK/i1.log" >&2
  fail "install exits 0"
}
ok "install exits 0"
assert "current symlink exists" test -L "$P/current"
assert "current points at $VER_A" test "$(basename "$(readlink -f "$P/current")")" = "$VER_A"
assert "venv exists" test -x "$P/venv/bin/python"
"$P/venv/bin/gridhaven" --help >/dev/null || fail "gridhaven --help from venv"
ok "gridhaven --help works from the venv"
assert "env file exists under prefix/etc" test -f "$ENVF"
secret1="$(sed -n 's/^GRIDHAVEN_SECRET_KEY=//p' "$ENVF")"
[[ "$secret1" =~ ^[0-9a-f]{64}$ ]] || fail "secret is not 64 hex chars"
ok "env file has a 64-hex secret"
assert "env file mode 0640" test "$(stat -c %a "$ENVF")" = "640"
grep -q "^GRIDHAVEN_DATA_DIR=$P/data$" "$ENVF" || fail "data dir not set"
grep -q "^GRIDHAVEN_STATIC_DIR=$P/current/static$" "$ENVF" || fail "static dir not set"
grep -q '^GRIDHAVEN_PORT=8080$' "$ENVF" || fail "port not set"
ok "env file paths and port"
assert "database migrated" test -f "$P/data/gridhaven.db"
assert "gridhaven.service written under prefix/etc" test -f "$P/etc/systemd/system/gridhaven.service"
assert "no cloudflared unit without a token" test ! -e "$P/etc/systemd/system/cloudflared.service"
assert "no cloudflared env without a token" test ! -e "$P/etc/cloudflared.env"

# ---- idempotent second run -----------------------------------------------------
run install --tarball "$TAR_A" >"$WORK/i2.log" || {
  cat "$WORK/i2.log" >&2
  fail "second install exits 0"
}
ok "second install exits 0"
secret2="$(sed -n 's/^GRIDHAVEN_SECRET_KEY=//p' "$ENVF")"
assert "second run keeps the secret" test "$secret1" = "$secret2"

# ---- update --------------------------------------------------------------------
run update --tarball "$TAR_B" >"$WORK/u.log" || {
  cat "$WORK/u.log" >&2
  fail "update exits 0"
}
ok "update exits 0"
assert "update repoints current to $VER_B" test "$(basename "$(readlink -f "$P/current")")" = "$VER_B"
assert "update keeps the secret" test "$(sed -n 's/^GRIDHAVEN_SECRET_KEY=//p' "$ENVF")" = "$secret1"
assert "old release kept" test -d "$P/releases/$VER_A"

# ---- tunnel --------------------------------------------------------------------
out="$(run install --tarball "$TAR_B" --tunnel-token abc 2>&1)" || {
  echo "$out" >&2
  fail "install with tunnel token exits 0"
}
ok "install with tunnel token exits 0"
if grep -q 'abc' <<<"$out"; then fail "token leaked to output"; fi
ok "token is not in stdout/stderr"
assert "cloudflared env written" test -f "$P/etc/cloudflared.env"
assert "cloudflared env mode 0600" test "$(stat -c %a "$P/etc/cloudflared.env")" = "600"
assert "cloudflared unit written" test -f "$P/etc/systemd/system/cloudflared.service"
grep -q -- '--metrics 127.0.0.1:20241 run' "$P/etc/systemd/system/cloudflared.service" || fail "cloudflared ExecStart"
grep -q '^GRIDHAVEN_TUNNEL_METRICS_URL=http://127.0.0.1:20241$' "$ENVF" || fail "metrics url not set"
ok "tunnel metrics url set"
assert "secret still unchanged" test "$(sed -n 's/^GRIDHAVEN_SECRET_KEY=//p' "$ENVF")" = "$secret1"

# ---- uninstall -----------------------------------------------------------------
run uninstall >/dev/null || fail "uninstall exits 0"
assert "uninstall removes the venv" test ! -e "$P/venv"
assert "uninstall keeps data" test -d "$P/data"
assert "uninstall keeps config" test -f "$ENVF"

echo "all $PASS checks passed"
