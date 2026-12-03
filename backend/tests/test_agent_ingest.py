import random
from datetime import UTC, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from test_agents import ENROLL, app_session, auth, make_token, report_body

from gridhaven import agents
from gridhaven.agent_ingest import IngestLimiter, jittered_interval
from gridhaven.config import get_settings
from gridhaven.models import Agent, AgentMetric

UID2 = "host-0002-abcd"


@pytest.fixture
def tight(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GRIDHAVEN_AGENT_INGEST_PER_S", "1")
    monkeypatch.setenv("GRIDHAVEN_AGENT_INGEST_BURST", "2")
    get_settings.cache_clear()


@pytest.fixture
def nojitter(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GRIDHAVEN_AGENT_JITTER_PCT", "0")
    get_settings.cache_clear()


def enrol(client: TestClient, uid: str) -> str:
    token = make_token(client)["token"]
    res = client.post("/api/agent/enroll", json={**ENROLL, "agent_uid": uid}, headers=auth(token))
    assert res.status_code == 200, res.text
    return token


def test_jittered_interval() -> None:
    assert jittered_interval(30, 0) == 30
    rng = random.Random(7)
    vals = [jittered_interval(30, 10, rng) for _ in range(500)]
    assert all(27 <= v <= 33 for v in vals) and len(set(vals)) >= 3
    rng = random.Random(1)
    assert all(jittered_interval(5, 50, rng) >= 5 for _ in range(200))
    rng = random.Random(2)
    vals = [jittered_interval(100, 90, rng) for _ in range(500)]
    assert all(50 <= v <= 150 for v in vals) and max(vals) > 110


def test_limiter_bucket() -> None:
    now = [0.0]
    lim = IngestLimiter(rate_per_s=2, burst=3, clock=lambda: now[0])
    assert [lim.take() for _ in range(3)] == [None, None, None]
    wait = lim.take()
    assert wait is not None and wait == pytest.approx(0.5)
    now[0] += 0.5
    assert lim.take() is None
    assert lim.take() is not None
    lim.reset()
    assert lim.take() is None
    free = IngestLimiter(rate_per_s=0, burst=1)
    assert all(free.take() is None for _ in range(1000))


def test_global_cap_across_tokens(tight: None, client: TestClient) -> None:
    client.post("/api/canvases", json={"name": "Lab"})
    t1, t2 = enrol(client, "host-0001-abcd"), enrol(client, UID2)
    assert client.post("/api/agent/report", json=report_body(), headers=auth(t1)).status_code == 202
    assert (
        client.post("/api/agent/report", json=report_body(UID2), headers=auth(t2)).status_code
        == 202
    )
    with app_session() as s:
        before = s.scalar(select(func.count()).select_from(AgentMetric))
    res = client.post("/api/agent/report", json=report_body(), headers=auth(t1))
    assert res.status_code == 429 and res.json()["detail"] == "Server busy"
    retry = res.headers["Retry-After"]
    assert retry.isdigit() and int(retry) >= 1
    with app_session() as s:
        assert s.scalar(select(func.count()).select_from(AgentMetric)) == before


def test_enrolment_not_blocked_when_bucket_empty(tight: None, client: TestClient) -> None:
    client.post("/api/canvases", json={"name": "Lab"})
    t1 = enrol(client, "host-0001-abcd")
    for _ in range(3):
        client.post("/api/agent/report", json=report_body(), headers=auth(t1))
    assert client.post("/api/agent/report", json=report_body(), headers=auth(t1)).status_code == 429
    t2 = make_token(client)["token"]
    res = client.post("/api/agent/enroll", json={**ENROLL, "agent_uid": UID2}, headers=auth(t2))
    assert res.status_code == 200


def test_report_next_in_default_jitter(client: TestClient) -> None:
    client.post("/api/canvases", json={"name": "Lab"})
    token = enrol(client, "host-0001-abcd")
    res = client.post("/api/agent/report", json=report_body(), headers=auth(token))
    assert res.status_code == 202
    assert 27 <= res.json()["next_in_s"] <= 33


def test_report_next_in_no_jitter(nojitter: None, client: TestClient) -> None:
    client.post("/api/canvases", json={"name": "Lab"})
    token = enrol(client, "host-0001-abcd")
    res = client.post("/api/agent/report", json=report_body(), headers=auth(token))
    assert res.json()["next_in_s"] == 30


def test_slowest_jittered_agent_not_flipped_down(client: TestClient) -> None:
    client.post("/api/canvases", json={"name": "Lab"})
    token = enrol(client, "host-0001-abcd")
    client.post("/api/agent/report", json=report_body(), headers=auth(token))
    with app_session() as s:
        seen = s.scalars(select(Agent)).one().last_seen_at
        assert seen is not None
        seen = seen.replace(tzinfo=UTC)
        assert agents.sweep_offline(s, seen + timedelta(seconds=30 * 1.5)) == 0
