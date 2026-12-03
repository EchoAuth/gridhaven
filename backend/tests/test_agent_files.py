from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from gridhaven.config import get_settings
from gridhaven.main import create_app

PATHS = {
    "/agent/install.sh": ("text/x-shellscript", "#!/bin/sh\n"),
    "/agent/gridhaven-agent.mjs": ("text/javascript", "export {};\n"),
    "/agent/gridhaven-agent.mjs.sha256": ("text/plain", "abc  gridhaven-agent.mjs\n"),
}


@pytest.fixture
def dist(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    d = tmp_path / "dist"
    d.mkdir()
    monkeypatch.setenv("GRIDHAVEN_AGENT_DIST_DIR", str(d))
    get_settings.cache_clear()
    return d


def test_served_without_session(dist: Path, anon_client: TestClient) -> None:
    for url, (ctype, body) in PATHS.items():
        (dist / url.rsplit("/", 1)[1]).write_text(body)
        res = anon_client.get(url)
        assert res.status_code == 200, url
        assert res.headers["content-type"].startswith(ctype)
        assert res.text == body
    assert anon_client.get("/agent/install.sh").headers["cache-control"] == "no-cache"


def test_missing_is_404_json(dist: Path, anon_client: TestClient) -> None:
    for url in PATHS:
        res = anon_client.get(url)
        assert res.status_code == 404
        assert res.json() == {"detail": "agent bundle not built"}


def test_unset_dir_is_404(monkeypatch: pytest.MonkeyPatch, anon_client: TestClient) -> None:
    monkeypatch.setenv("GRIDHAVEN_AGENT_DIST_DIR", "")
    get_settings.cache_clear()
    assert anon_client.get("/agent/install.sh").status_code == 404


def test_other_paths_404(dist: Path, anon_client: TestClient) -> None:
    (dist.parent / "pyproject.toml").write_text("x")
    (dist / "secret.txt").write_text("x")
    for url in (
        "/agent/../pyproject.toml",
        "/agent/other",
        "/agent/secret.txt",
        "/agent/%2e%2e/pyproject.toml",
        "/agent",
    ):
        assert anon_client.get(url).status_code == 404, url


def test_other_paths_404_with_spa(
    dist: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    static = tmp_path / "static"
    static.mkdir()
    (static / "index.html").write_text("<html></html>")
    monkeypatch.setenv("GRIDHAVEN_STATIC_DIR", str(static))
    get_settings.cache_clear()
    with TestClient(create_app()) as c:
        (dist / "install.sh").write_text("#!/bin/sh\n")
        assert c.get("/agent/install.sh").text == "#!/bin/sh\n"
        assert c.get("/agent/other").status_code == 404
        assert c.get("/agent/gridhaven-agent.mjs").status_code == 404


def test_api_auth_unchanged(anon_client: TestClient) -> None:
    assert anon_client.get("/api/canvases").status_code == 401
