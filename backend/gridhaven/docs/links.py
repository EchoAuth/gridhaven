import re
import unicodedata

_FENCE_RE = re.compile(
    r"(^|\n)[ \t]*(`{3,}|~{3,})[^\n]*\n.*?(\n[ \t]*\2[`~]*[ \t]*(?=\n|$)|\Z)", re.S
)
_INLINE_CODE_RE = re.compile(r"(`+)(?:(?!\1).)+?\1", re.S)
_LINK_RE = re.compile(r"\[\[([^\[\]\n]+?)\]\]")


def slugify(text: str) -> str:
    folded = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-z0-9]+", "-", folded.lower()).strip("-")
    return slug[:120].strip("-")


def extract_links(md: str) -> list[str]:
    text = _FENCE_RE.sub("\n", md)
    text = _INLINE_CODE_RE.sub("", text)
    seen: dict[str, None] = {}
    for match in _LINK_RE.finditer(text):
        target = match.group(1).split("|", 1)[0]
        slug = slugify(target)
        if slug:
            seen.setdefault(slug)
    return list(seen)
