#!/usr/bin/env bash
# Build dist/gridhaven-<version>.tar.gz (+ .sha256). Usage: build-release.sh [version]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

VERSION="${1:-}"
if [ -z "$VERSION" ]; then
  VERSION="$(sed -n 's/^version *= *"\([^"]*\)".*/\1/p' backend/pyproject.toml | head -n1)"
fi
[ -n "$VERSION" ] || {
  echo "error: cannot determine version" >&2
  exit 1
}

NAME="gridhaven-$VERSION"
OUT="$ROOT/dist"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

(cd frontend && npm ci && npm run build)
(cd agent && npm ci && npm run build)

mkdir -p "$STAGE/$NAME/backend" "$OUT"
cp backend/pyproject.toml "$STAGE/$NAME/backend/"
tar -C backend --exclude='__pycache__' --exclude='*.pyc' --exclude='tests' -cf - gridhaven |
  tar -C "$STAGE/$NAME/backend" -xf -
cp -R frontend/dist "$STAGE/$NAME/static"
mkdir -p "$STAGE/$NAME/agent"
for f in gridhaven-agent.mjs gridhaven-agent.mjs.sha256 install.sh; do
  cp "agent/dist/$f" "$STAGE/$NAME/agent/"
done
cp LICENSE .env.example "$STAGE/$NAME/"
printf '%s\n' "$VERSION" >"$STAGE/$NAME/VERSION"

TARBALL="$OUT/$NAME.tar.gz"
tar -C "$STAGE" --sort=name --owner=0 --group=0 --numeric-owner -czf "$TARBALL" "$NAME"
(cd "$OUT" && sha256sum "$NAME.tar.gz" >"$NAME.tar.gz.sha256")
echo "Built $TARBALL"
