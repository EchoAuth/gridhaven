import json
import uuid
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from test_agents import ENROLL, UID, auth, make_token, report_body

from gridhaven.agent_release import rollout_bucket, update_offer
from gridhaven.api import agent as agent_api
from gridhaven.config import get_settings


@pytest.fixture(autouse=True)
def _reset_agent_rate_limits():
    agent_api.reset_rate_limits()
    yield
    agent_api.reset_rate_limits()


@pytest.fixture
def dist(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    d = tmp_path / "dist"
    d.mkdir()
    (d / "version.json").write_text(json.dumps({"version": "0.2.0", "sha256": "ab" * 32}))
    (d / "gridhaven-agent.mjs").write_text("// bundle")
    monkeypatch.setenv("GRIDHAVEN_AGENT_DIST_DIR", str(d))
    monkeypatch.delenv("GRIDHAVEN_AGENT_LATEST_VERSION", raising=False)
    monkeypatch.delenv("GRIDHAVEN_AGENT_ROLLOUT_PCT", raising=False)
    get_settings.cache_clear()
    return d


def _enrol(client: TestClient, uid: str, canvas: int) -> str:
    token = make_token(client, canvas_id=canvas)["token"]
    res = client.post("/api/agent/enroll", json={**ENROLL, "agent_uid": uid}, headers=auth(token))
    assert res.status_code == 200, res.text
    return token


def _canvas(client: TestClient) -> int:
    return client.post("/api/canvases", json={"name": "Lab"}).json()["id"]


def _report(client: TestClient, token: str, uid: str) -> dict:
    body = {**report_body(uid), "version": "0.1.0", "self_update": True}
    res = client.post("/api/agent/report", json=body, headers=auth(token))
    assert res.status_code == 202, res.text
    return res.json()


def _uid_with_bucket(pred) -> str:
    while True:
        uid = uuid.uuid4().hex
        if pred(rollout_bucket(uid)):
            return uid


def test_bucket_is_deterministic_and_spread(dist: Path) -> None:
    assert rollout_bucket("abc-12345") == rollout_bucket("abc-12345")
    uids = [uuid.uuid4().hex for _ in range(1000)]
    assert all(0 <= rollout_bucket(u) <= 99 for u in uids)
    picked = sum(1 for u in uids if rollout_bucket(u) < 30)
    assert 250 <= picked <= 350


def test_widening_is_monotonic(dist: Path) -> None:
    for _ in range(300):
        uid = uuid.uuid4().hex
        if update_offer("0.1.0", True, uid, 20) is not None:
            assert update_offer("0.1.0", True, uid, 50) is not None
    assert update_offer("0.1.0", True, "x" * 12, 100) is not None
    assert update_offer("0.1.0", True, "x" * 12, 0) is None


def test_report_follows_rollout(dist: Path, client: TestClient) -> None:
    token = _enrol(client, UID, _canvas(client))
    bucket = rollout_bucket(UID)
    assert _report(client, token, UID)["update"] is not None
    for pct, offered in ((0, False), (bucket, False), (bucket + 1, True), (100, True)):
        assert (
            client.put("/api/agent-release/rollout", json={"rollout_pct": pct}).status_code == 200
        )
        assert (_report(client, token, UID)["update"] is not None) is offered, pct
    # the announced version is unaffected by rollout
    client.put("/api/agent-release/rollout", json={"rollout_pct": 0})
    assert _report(client, token, UID)["latest_version"] == "0.2.0"


def test_get_put_and_eligible(
    dist: Path, client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    body = client.get("/api/agent-release").json()
    assert body["rollout_pct"] == 100 and body["rollout_source"] == "env"
    canvas = _canvas(client)
    low = [_uid_with_bucket(lambda b: b < 40) for _ in range(2)]
    high = _uid_with_bucket(lambda b: b >= 40)
    for uid in (*low, high):
        _enrol(client, uid, canvas)
    assert client.get("/api/agent-release").json()["eligible"] == 3
    res = client.put("/api/agent-release/rollout", json={"rollout_pct": 40})
    assert res.status_code == 200
    got = client.get("/api/agent-release").json()
    assert got == res.json()
    assert got["rollout_pct"] == 40 and got["rollout_source"] == "setting"
    assert got["outdated"] == 3 and got["eligible"] == 2
    for bad in (101, -1):
        assert (
            client.put("/api/agent-release/rollout", json={"rollout_pct": bad}).status_code == 422
        )
    assert client.get("/api/agent-release").json()["rollout_pct"] == 40
    client.put("/api/agent-release/rollout", json={"rollout_pct": 0})
    assert client.get("/api/agent-release").json()["eligible"] == 0


def test_env_default_and_clamp(dist: Path, client: TestClient, monkeypatch) -> None:
    monkeypatch.setenv("GRIDHAVEN_AGENT_ROLLOUT_PCT", "250")
    get_settings.cache_clear()
    assert get_settings().agent_rollout_pct == 100
    monkeypatch.setenv("GRIDHAVEN_AGENT_ROLLOUT_PCT", "15")
    get_settings.cache_clear()
    body = client.get("/api/agent-release").json()
    assert body["rollout_pct"] == 15 and body["rollout_source"] == "env"


def test_put_requires_auth(dist: Path, anon_client: TestClient) -> None:
    res = anon_client.put("/api/agent-release/rollout", json={"rollout_pct": 10})
    assert res.status_code == 401
