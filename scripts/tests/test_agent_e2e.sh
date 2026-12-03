#!/usr/bin/env bash
# End to end: a real Gridhaven server plus the built agent bundle, in a temp data dir.
# Needs the backend installed (pip install -e backend, or backend/.venv), node 22, curl, python3.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/../.." && pwd)"
bundle="$repo/agent/dist/gridhaven-agent.mjs"
tmp="$(mktemp -d)"
server_pid=""
cleanup() {
  if [ -n "$server_pid" ]; then kill "$server_pid" 2>/dev/null || true; fi
  rm -rf "$tmp"
}
trap cleanup EXIT

fail() {
  echo "FAIL: $*" >&2
  if [ -f "$tmp/server.log" ]; then tail -n 30 "$tmp/server.log" >&2; fi
  exit 1
}

for tool in node python3 curl; do command -v "$tool" >/dev/null || fail "$tool is required"; done

# Backend executables: GRIDHAVEN_BIN_DIR, else backend/.venv, else PATH.
bin_dir="${GRIDHAVEN_BIN_DIR:-}"
if [ -z "$bin_dir" ] && [ -x "$repo/backend/.venv/bin/gridhaven" ]; then bin_dir="$repo/backend/.venv/bin"; fi
gh_bin() { if [ -n "$bin_dir" ]; then echo "$bin_dir/$1"; else echo "$1"; fi; }

if [ ! -f "$bundle" ]; then
  (cd "$repo/agent" && npm ci && npm run build) >/dev/null || fail "agent build failed"
fi

json() { python3 -c "import json,sys; d=json.load(sys.stdin); $1"; }

export GRIDHAVEN_SECRET_KEY=test
export GRIDHAVEN_DATA_DIR="$tmp/data"
mkdir -p "$GRIDHAVEN_DATA_DIR" "$tmp/state"
"$(gh_bin gridhaven)" migrate >"$tmp/migrate.log" 2>&1 || { cat "$tmp/migrate.log" >&2; fail "migrate failed"; }

port="$(python3 -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])')"
url="http://127.0.0.1:$port"
"$(gh_bin uvicorn)" gridhaven.main:create_app --factory --host 127.0.0.1 --port "$port" >"$tmp/server.log" 2>&1 &
server_pid=$!
up=""
for _ in $(seq 1 100); do
  if curl -fsS "$url/api/health" >/dev/null 2>&1; then up=1; break; fi
  kill -0 "$server_pid" 2>/dev/null || fail "server exited early"
  sleep 0.2
done
[ -n "$up" ] || fail "server did not become healthy"

jar="$tmp/cookies"
curl -fsS -c "$jar" -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"correct-horse-battery"}' "$url/api/auth/setup" >/dev/null \
  || fail "auth setup failed"

# An agent needs a canvas to put its node on.
curl -fsS -b "$jar" -H 'Content-Type: application/json' -d '{"name":"E2E"}' "$url/api/canvases" >/dev/null \
  || fail "creating a canvas failed"

created="$(curl -fsS -b "$jar" -H 'Content-Type: application/json' \
  -d '{"name":"e2e-host","tags":["e2e"]}' "$url/api/agent-tokens")" || fail "creating the agent token failed"
token="$(printf '%s' "$created" | json 'print(d["token"])')"
case "$token" in gha_*) ;; *) fail "unexpected token shape" ;; esac

agent=(node "$bundle" --url "$url" --token "$token" --name e2e-host --state-dir "$tmp/state")

"${agent[@]}" --once >"$tmp/agent.log" 2>&1 || { cat "$tmp/agent.log" >&2; fail "agent --once exited non-zero"; }

listing="$(curl -fsS -b "$jar" "$url/api/agent-tokens")"
printf '%s' "$listing" | json '
t = d[0]["agent"]
assert t is not None, "token has no agent"
assert t["online"] is True, "agent is not online"
assert t["last_seen_at"], "last_seen_at is empty"
' || fail "agent-tokens does not show the agent online"

agents="$(curl -fsS -b "$jar" "$url/api/agents")"
printf '%s' "$agents" | json '
assert len(d) == 1, f"expected one agent, got {len(d)}"
assert d[0]["node_id"], "agent has no node_id"
' || fail "agents list is wrong"

node "$bundle" doctor --url "$url" --token "$token" --state-dir "$tmp/state" >"$tmp/doctor.log" 2>&1 \
  || { cat "$tmp/doctor.log" >&2; fail "doctor exited non-zero"; }

echo "ok: agent enrolled, reported once, doctor passed"
