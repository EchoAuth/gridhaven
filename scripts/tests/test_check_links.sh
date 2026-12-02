#!/usr/bin/env bash
# Tests for scripts/check-links.py using a throwaway docs tree.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
script="$here/../check-links.py"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

fail() {
  echo "FAIL: $*" >&2
  exit 1
}

mkdir -p "$tmp/docs"
cat >"$tmp/README.md" <<'EOF'
# Title

See [guide](docs/guide.md#setup-steps), [self](#title) and [web](https://example.com/nope).

```
[ignored](docs/not-here.md)
```
EOF
cat >"$tmp/CONTRIBUTING.md" <<'EOF'
# Contributing

Back to the [readme](README.md).
EOF
cat >"$tmp/docs/guide.md" <<'EOF'
# Guide

## Setup steps

Text with ![image](shot.png).
EOF
: >"$tmp/docs/shot.png"

out="$(python3 "$script" "$tmp")" || fail "clean tree should pass: $out"
case "$out" in "links ok ("*" checked)") ;; *) fail "unexpected output: $out" ;; esac

# A missing file
echo 'Bad [x](docs/nope.md).' >>"$tmp/README.md"
if out="$(python3 "$script" "$tmp")"; then fail "missing file should fail"; fi
case "$out" in *"README.md:"*": broken link -> docs/nope.md"*) ;; *) fail "no file:line message: $out" ;; esac

# A missing anchor
sed -i '$d' "$tmp/README.md"
echo 'Bad [x](docs/guide.md#missing).' >>"$tmp/README.md"
if out="$(python3 "$script" "$tmp")"; then fail "missing anchor should fail"; fi
case "$out" in *"broken link -> docs/guide.md#missing"*) ;; *) fail "anchor not reported: $out" ;; esac

# A missing image and a bad same-file anchor
sed -i '$d' "$tmp/README.md"
echo '![x](docs/none.png) [y](#nowhere)' >>"$tmp/README.md"
if out="$(python3 "$script" "$tmp")"; then fail "missing image should fail"; fi
case "$out" in *"docs/none.png"*"#nowhere"* | *"docs/none.png"*) ;; *) fail "image not reported: $out" ;; esac
case "$out" in *"-> #nowhere"*) ;; *) fail "same-file anchor not reported: $out" ;; esac

# The real repository passes
python3 "$script" >/dev/null || fail "repository links should pass"

echo "check-links tests passed"
