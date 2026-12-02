import difflib


def unified_diff(a: str, b: str, a_label: str, b_label: str, context: int = 3) -> str:
    """A unified diff of two texts; empty when they are the same."""
    lines = difflib.unified_diff(
        a.splitlines(),
        b.splitlines(),
        fromfile=a_label,
        tofile=b_label,
        n=context,
        lineterm="",
    )
    out = "\n".join(lines)
    return out + "\n" if out else ""


def diff_stats(diff: str) -> dict[str, int]:
    """Count added and removed lines, skipping the two file header lines."""
    added = removed = 0
    in_hunk = False
    for line in diff.splitlines():
        if line.startswith("@@"):
            in_hunk = True
        elif not in_hunk:
            continue
        elif line.startswith("+"):
            added += 1
        elif line.startswith("-"):
            removed += 1
    return {"added": added, "removed": removed}
