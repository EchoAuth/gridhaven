import re
import subprocess
import sys
from pathlib import Path

from gridhaven.config import Settings, get_settings
from gridhaven.main import create_app


def _repo_root() -> Path:
    for parent in Path(__file__).resolve().parents:
        if (parent / "docs").is_dir() and (parent / "backend").is_dir():
            return parent
    raise AssertionError("repo root not found")


ROOT = _repo_root()
DOC_FILES = [
    ROOT / "docs" / "cloudflare-tunnel.md",
    ROOT / "docs" / "configuration.md",
    ROOT / "docs" / "api.md",
    ROOT / "docs" / "pages.md",
    ROOT / "docs" / "ports-and-cabling.md",
    ROOT / "docs" / "alerts.md",
    ROOT / "CONTRIBUTING.md",
]


def _env_name(field: str, info) -> str:
    alias = info.validation_alias
    return alias if isinstance(alias, str) else f"GRIDHAVEN_{field.upper()}"


def test_configuration_lists_every_setting() -> None:
    text = (ROOT / "docs" / "configuration.md").read_text()
    missing = [
        _env_name(name, info)
        for name, info in Settings.model_fields.items()
        if _env_name(name, info) not in text
    ]
    assert not missing, f"undocumented settings: {missing}"


def test_env_example_vars_documented() -> None:
    text = (ROOT / "docs" / "configuration.md").read_text()
    keys = set()
    for line in (ROOT / ".env.example").read_text().splitlines():
        m = re.match(r"^#?\s*([A-Z][A-Z0-9_]*)=", line)
        if m:
            keys.add(m.group(1))
    assert keys
    missing = sorted(k for k in keys if k not in text)
    assert not missing, f"undocumented .env.example keys: {missing}"


def test_api_doc_lists_every_route() -> None:
    get_settings.cache_clear()
    text = (ROOT / "docs" / "api.md").read_text()
    paths = create_app().openapi()["paths"]
    missing = [p for p in paths if p not in text]
    assert not missing, f"undocumented routes: {missing}"


def test_docs_exist_and_no_placeholders() -> None:
    for path in DOC_FILES:
        assert path.is_file(), path
        text = path.read_text()
        assert text.strip(), path
        for word in ("TODO", "lorem", "TBD"):
            assert word not in text, f"{word} in {path}"


def test_every_nav_page_has_a_section_in_pages_doc() -> None:
    nav = (ROOT / "frontend" / "src" / "app" / "nav.ts").read_text()
    labels = re.findall(r'\blabel:\s*"([^"]+)"', nav)
    # Group labels sit beside an `id:` and an `items:` list; page labels sit inside it.
    groups = re.findall(r'id:\s*"[^"]+",\s*label:\s*"([^"]+)"', nav)
    pages = [label for label in labels if label not in groups]
    assert len(pages) == 20, pages
    text = (ROOT / "docs" / "pages.md").read_text()
    headings = {m.group(1).strip() for m in re.finditer(r"^### (.+)$", text, re.M)}
    missing = [label for label in pages if label not in headings]
    assert not missing, f"nav pages missing from docs/pages.md: {missing}"


def test_markdown_links_resolve() -> None:
    result = subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "check-links.py")],
        capture_output=True,
        text=True,
        cwd=ROOT,
        check=False,
    )
    assert result.returncode == 0, result.stdout + result.stderr
