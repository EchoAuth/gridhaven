import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from test_agents import ENROLL, auth, make_token, report_body

from gridhaven.agent_release import is_outdated, latest_release
from gridhaven.api import agent as agent_api
from gridhaven.config import get_settings


@pytest.fixture(autouse=True)
def _reset_agent_rate_limits():
    agent_api.reset_rate_limits()
    yield
    agent_api.reset_rate_limits()


@pytest.mark.parametrize(
    ("version", "latest", "expected"),
    [
        ("0.1.0", "0.2.0", True),
        ("0.10.0", "0.9.0", False),
        ("0.9.0", "0.10.0", True),
        ("0.2.0", "0.2.0", False),
        ("v0.1.0", "0.2.0", True),
        ("0.2.0-rc1", "0.2.0", False),
        ("0.1.0+build5", "v0.2.0-rc1", True),
        ("", "0.2.0", False),
        ("0.1.0", "", False),
        ("0.1.0", None, False),
        ("garbage", "0.2.0", False),
        ("0.1.0", "garbage", False),
        ("0.1", "0.2.0", False),
    ],
)
def test_is_outdated(version: str, latest: str | None, expected: bool) -> None:
    assert is_outdated(version, latest) is expected


@pytest.fixture
def dist(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    d = tmp_path / "dist"
    d.mkdir()
    monkeypatch.setenv("GRIDHAVEN_AGENT_DIST_DIR", str(d))
    monkeypatch.delenv("GRIDHAVEN_AGENT_LATEST_VERSION", raising=False)
    get_settings.cache_clear()
    return d


def _write(dist: Path, version: str, sha: str = "ab" * 32) -> None:
    (dist / "version.json").write_text(json.dumps({"version": version, "sha256": sha}))


def _canvas(client: TestClient) -> int:
    return client.post("/api/canvases", json={"name": "Lab"}).json()["id"]


def _enrol(client: TestClient) -> str:
    token = make_token(client, canvas_id=_canvas(client))["token"]
    assert client.post("/api/agent/enroll", json=ENROLL, headers=auth(token)).status_code == 200
    return token


def test_report_summary_fleet_and_release(dist: Path, client: TestClient) -> None:
    _write(dist, "0.2.0")
    token = _enrol(client)
    res = client.post("/api/agent/report", json=report_body(), headers=auth(token))
    assert res.status_code == 202
    assert res.json()["latest_version"] == "0.2.0"

    listed = client.get("/api/agent-tokens").json()
    assert listed[0]["agent"]["outdated"] is True
    fleet = client.get("/api/fleet").json()
    assert fleet["rows"][0]["outdated"] is True
    assert fleet["counters"]["outdated"] == 1
    assert client.get("/api/agent-release").json() == {
        "latest_version": "0.2.0",
        "sha256": "ab" * 32,
        "outdated": 1,
        "total": 1,
        "rollout_pct": 100,
        "rollout_source": "env",
        "eligible": 1,
    }


def test_current_agent_is_not_outdated(dist: Path, client: TestClient) -> None:
    _write(dist, "0.1.0")
    _enrol(client)
    assert client.get("/api/fleet").json()["counters"]["outdated"] == 0
    assert client.get("/api/agent-release").json()["outdated"] == 0


def test_enroll_announces_latest(dist: Path, client: TestClient) -> None:
    _write(dist, "0.2.0")
    token = make_token(client, canvas_id=_canvas(client))["token"]
    res = client.post("/api/agent/enroll", json=ENROLL, headers=auth(token))
    assert res.json()["latest_version"] == "0.2.0"


def test_env_beats_file(dist: Path, client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _write(dist, "0.2.0")
    monkeypatch.setenv("GRIDHAVEN_AGENT_LATEST_VERSION", "0.3.0")
    get_settings.cache_clear()
    release = latest_release()
    assert release is not None and release.version == "0.3.0" and release.sha256 is None
    _enrol(client)
    body = client.get("/api/agent-release").json()
    assert body["latest_version"] == "0.3.0" and body["sha256"] is None and body["outdated"] == 1
    monkeypatch.setenv("GRIDHAVEN_AGENT_LATEST_VERSION", "0.2.0")
    get_settings.cache_clear()
    release = latest_release()
    assert release is not None and release.sha256 == "ab" * 32


def test_nothing_known(dist: Path, client: TestClient) -> None:
    token = _enrol(client)
    res = client.post("/api/agent/report", json=report_body(), headers=auth(token))
    assert res.json()["latest_version"] is None
    assert client.get("/api/fleet").json()["counters"]["outdated"] == 0
    assert client.get("/api/agent-release").json() == {
        "latest_version": None,
        "sha256": None,
        "outdated": 0,
        "total": 1,
        "rollout_pct": 100,
        "rollout_source": "env",
        "eligible": 0,
    }


def test_file_cache_follows_mtime(dist: Path) -> None:
    _write(dist, "0.2.0")
    first = latest_release()
    assert first is not None and first.version == "0.2.0"
    _write(dist, "0.4.0")
    import os

    stat = (dist / "version.json").stat()
    os.utime(dist / "version.json", ns=(stat.st_atime_ns, stat.st_mtime_ns + 5_000_000))
    second = latest_release()
    assert second is not None and second.version == "0.4.0"


def test_bad_file_is_ignored(dist: Path) -> None:
    (dist / "version.json").write_text("not json")
    assert latest_release() is None


def test_requires_session(dist: Path, anon_client: TestClient) -> None:
    assert anon_client.get("/api/agent-release").status_code == 401


def _report(client: TestClient, token: str, *, self_update: bool | None, version: str = "0.0.1"):
    body = {**report_body(), "version": version}
    if self_update is not None:
        body["self_update"] = self_update
    res = client.post("/api/agent/report", json=body, headers=auth(token))
    assert res.status_code == 202
    return res.json()


def test_offer_when_outdated_and_opted_in(dist: Path, client: TestClient) -> None:
    _write(dist, "0.1.0")
    (dist / "gridhaven-agent.mjs").write_text("// bundle")
    token = _enrol(client)
    assert _report(client, token, self_update=True)["update"] == {
        "version": "0.1.0",
        "url": "/agent/gridhaven-agent.mjs",
        "sha256": "ab" * 32,
    }


def test_no_offer_without_opt_in(dist: Path, client: TestClient) -> None:
    _write(dist, "0.1.0")
    (dist / "gridhaven-agent.mjs").write_text("// bundle")
    token = _enrol(client)
    assert _report(client, token, self_update=None)["update"] is None
    assert _report(client, token, self_update=False)["update"] is None


def test_no_offer_when_current(dist: Path, client: TestClient) -> None:
    _write(dist, "0.1.0")
    (dist / "gridhaven-agent.mjs").write_text("// bundle")
    token = _enrol(client)
    assert _report(client, token, self_update=True, version="0.1.0")["update"] is None


def test_no_offer_without_sha(
    dist: Path, client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    _write(dist, "0.1.0")
    (dist / "gridhaven-agent.mjs").write_text("// bundle")
    monkeypatch.setenv("GRIDHAVEN_AGENT_LATEST_VERSION", "0.3.0")
    get_settings.cache_clear()
    token = _enrol(client)
    assert _report(client, token, self_update=True)["update"] is None


def test_no_offer_without_bundle_file(dist: Path, client: TestClient) -> None:
    _write(dist, "0.1.0")
    token = _enrol(client)
    assert _report(client, token, self_update=True)["update"] is None
