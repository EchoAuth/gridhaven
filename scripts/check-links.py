#!/usr/bin/env python3
"""Check relative Markdown links and anchors in the repository docs.

Scans README.md, CONTRIBUTING.md and docs/**/*.md. For every relative link or image the target
file must exist, and an anchor must match a heading of the target (GitHub-style slug). Links to
http(s) and mailto, and anything inside fenced code, are skipped.

Usage: check-links.py [ROOT]   (ROOT defaults to the repository root)
"""

from __future__ import annotations

import re
import sys
from pathlib import Path
from urllib.parse import unquote

FENCE = re.compile(r"^\s{0,3}(`{3,}|~{3,})")
HEADING = re.compile(r"^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$")
LINK = re.compile(r"!?\[(?:[^\]\\]|\\.)*\]\(\s*(<[^>]*>|[^)\s]*)(?:\s+(?:\"[^\"]*\"|'[^']*'))?\s*\)")
INLINE_CODE = re.compile(r"(`+)(?:(?!\1).)+?\1")
SKIP_SCHEMES = ("http:", "https:", "mailto:")


def slugify(heading: str) -> str:
    text = re.sub(r"!?\[([^\]]*)\]\([^)]*\)", r"\1", heading)
    text = text.replace("`", "").lower()
    text = re.sub(r"[^\w\- ]", "", text)
    return text.strip().replace(" ", "-")


def scan(path: Path) -> tuple[set[str], list[tuple[int, str]]]:
    """Return the heading slugs and the (line, target) links of one file, skipping fenced code."""
    slugs: set[str] = set()
    seen: dict[str, int] = {}
    links: list[tuple[int, str]] = []
    fence: str | None = None
    for no, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        m = FENCE.match(line)
        if m:
            marker = m.group(1)
            if fence is None:
                fence = marker[0]
            elif marker[0] == fence:
                fence = None
            continue
        if fence is not None:
            continue
        h = HEADING.match(line)
        if h:
            base = slugify(h.group(1))
            n = seen.get(base, 0)
            seen[base] = n + 1
            slugs.add(base if n == 0 else f"{base}-{n}")
        for lm in LINK.finditer(INLINE_CODE.sub("", line)):
            target = lm.group(1).strip("<>")
            if target:
                links.append((no, target))
    return slugs, links


def markdown_files(root: Path) -> list[Path]:
    files = [root / "README.md", root / "CONTRIBUTING.md"]
    files += sorted((root / "docs").glob("**/*.md"))
    return [f for f in files if f.is_file()]


def main(argv: list[str]) -> int:
    root = Path(argv[1]).resolve() if len(argv) > 1 else Path(__file__).resolve().parent.parent
    cache: dict[Path, set[str]] = {}
    failures: list[str] = []
    checked = 0
    for md in markdown_files(root):
        slugs, links = scan(md)
        cache[md] = slugs
        rel = md.relative_to(root)
        for no, target in links:
            if target.lower().startswith(SKIP_SCHEMES) or re.match(r"^[a-z][a-z0-9+.-]*:", target, re.I):
                continue
            checked += 1
            path_part, _, anchor = target.partition("#")
            path_part = unquote(path_part.split("?", 1)[0])
            anchor = unquote(anchor).lower()
            dest = md if path_part == "" else (md.parent / path_part).resolve()
            if not dest.exists():
                failures.append(f"{rel}:{no}: broken link -> {target}")
                continue
            if anchor and dest.is_file() and dest.suffix.lower() == ".md":
                if dest not in cache:
                    cache[dest] = scan(dest)[0]
                if anchor not in cache[dest]:
                    failures.append(f"{rel}:{no}: broken link -> {target}")
    if failures:
        print("\n".join(failures))
        return 1
    print(f"links ok ({checked} checked)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
