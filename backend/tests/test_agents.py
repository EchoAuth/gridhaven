from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from gridhaven import agent_rollups, agents
from gridhaven.api import agent as agent_api
from gridhaven.checks import scheduler
from gridhaven.config import get_settings
from gridhaven.db import SessionLocal, get_engine
from gridhaven.models import (
    Agent,
    AgentMetric,
    AgentToken,
    Check,
    CheckKind,
    CheckResult,
    CheckState,
    Node,
    NodeEvent,
    Zone,
)

UID = "host-0001-abcd"


@pytest.fixture(autouse=True)
def _reset_limits():
    agent_api.reset_rate_limits()
    yield
    agent_api.reset_rate_limits()


def app_session() -> Session:
    return SessionLocal(bind=get_engine())


def make_token(client: TestClient, **body) -> dict:
    res = client.post("/api/agent-tokens", json={"name": "edge", **body})
    assert res.status_code == 201, res.text
    return res.json()


def auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


ENROLL = {
    "agent_uid": UID,
    "hostname": "edge01",
    "os": "Debian 12",
    "kernel": "6.1.0",
    "version": "0.1.0",
    "interval_s": 30,
}


def report_body(uid: str = UID) -> dict:
    return {
        "agent_uid": uid,
        "sent_at": "2030-01-01T00:00:00Z",
        "version": "0.1.0",
        "uptime_s": 1000,
        "cpu_pct": 12.5,
        "load1": 0.4,
        "mem_pct": 40.0,
        "swap_pct": 0.0,
        "disks": [{"mount": "/", "used_bytes": 10, "total_bytes": 100}],
        "net_rx_bps": 100.0,
        "net_tx_bps": 50.0,
        "public_ip": "203.0.113.5",
    }


def enrolled(client: TestClient) -> tuple[str, dict]:
    client.post("/api/canvases", json={"name": "Lab"})
    token = make_token(client)["token"]
    res = client.post("/api/agent/enroll", json=ENROLL, headers=auth(token))
    assert res.status_code == 200, res.text
    return token, res.json()


def test_token_secret_shown_once_and_only_hash_stored(client: TestClient) -> None:
    created = make_token(client, tags=["edge", " "])
    secret = created["token"]
    assert secret.startswith("gha_")
    assert created["tags"] == ["edge"]
    listing = client.get("/api/agent-tokens")
    assert secret not in listing.text
    row = listing.json()[0]
    assert row["prefix"] == secret[4:12] and row["agent"] is None
    with app_session() as s:
        stored = s.scalars(select(AgentToken)).one()
        assert stored.token_hash != secret and secret not in stored.token_hash
        assert len(stored.token_hash) == 64


def test_token_unknown_canvas_422_and_revoke(client: TestClient) -> None:
    assert client.post("/api/agent-tokens", json={"name": "x", "canvas_id": 99}).status_code == 422
    created = make_token(client)
    assert client.delete(f"/api/agent-tokens/{created['id']}").status_code == 204
    assert client.delete(f"/api/agent-tokens/{created['id']}").status_code == 404
    assert client.get("/api/agent-tokens").json() == []


def test_token_kinds_do_not_cross(client: TestClient) -> None:
    token = make_token(client)["token"]
    assert client.get("/api/canvases", headers=auth(token)).status_code == 200  # session cookie
    client.cookies.clear()
    assert client.get("/api/canvases", headers=auth(token)).status_code == 401
    assert (
        client.post("/api/agent/report", json=report_body(), headers=auth(token)).status_code == 409
    )


def test_api_token_rejected_on_agent_routes(client: TestClient) -> None:
    api_token = client.post("/api/tokens", json={"name": "ci"}).json()["token"]
    res = client.post("/api/agent/report", json=report_body(), headers=auth(api_token))
    assert res.status_code == 401
    assert client.post("/api/agent/report", json=report_body()).status_code == 401
    assert (
        client.post("/api/agent/report", json=report_body(), headers=auth("gha_nope")).status_code
        == 401
    )


def test_enroll_creates_one_node_in_external_zone(client: TestClient) -> None:
    token, out = enrolled(client)
    again = client.post("/api/agent/enroll", json=ENROLL, headers=auth(token))
    assert again.status_code == 200 and again.json()["node_id"] == out["node_id"]
    with app_session() as s:
        node = s.scalars(select(Node)).one()
        zone = s.get(Zone, node.zone_id)
        assert zone is not None and zone.name == "External"
        assert node.type.value == "server" and node.label == "edge01"
        assert node.meta_json["agent"] is True and node.meta_json["agent_uid"] == UID
        checks = s.scalars(select(Check)).all()
        assert len(checks) == 1 and checks[0].kind == CheckKind.agent
        assert checks[0].target == f"agent:{UID}" and checks[0].interval_s == 30
        assert s.scalar(select(func.count()).select_from(Zone)) == 1


def test_enroll_other_uid_conflicts_and_revoked_is_401(client: TestClient) -> None:
    token, _ = enrolled(client)
    other = {**ENROLL, "agent_uid": "other-uid-12345"}
    assert client.post("/api/agent/enroll", json=other, headers=auth(token)).status_code == 409
    bad = {**ENROLL, "agent_uid": "short"}
    assert client.post("/api/agent/enroll", json=bad, headers=auth(token)).status_code == 422
    token_id = client.get("/api/agent-tokens").json()[0]["id"]
    client.delete(f"/api/agent-tokens/{token_id}")
    assert client.post("/api/agent/enroll", json=ENROLL, headers=auth(token)).status_code == 401


def test_enroll_without_canvas_conflicts(client: TestClient) -> None:
    token = make_token(client)["token"]
    assert client.post("/api/agent/enroll", json=ENROLL, headers=auth(token)).status_code == 409


def test_report_stores_metric_and_marks_up(client: TestClient) -> None:
    token, out = enrolled(client)
    res = client.post("/api/agent/report", json=report_body(), headers=auth(token))
    assert res.status_code == 202 and 27 <= res.json()["next_in_s"] <= 33
    with app_session() as s:
        metric = s.scalars(select(AgentMetric)).one()
        assert metric.cpu_pct == 12.5 and metric.disks_json[0]["mount"] == "/"
        agent = s.scalars(select(Agent)).one()
        assert agent.last_seen_at is not None
        assert agent.last_report_json["sent_at"].startswith("2030-01-01")
        check = s.scalars(select(Check)).one()
        assert check.last_state == CheckState.up
        assert s.scalars(select(CheckResult)).one().state == CheckState.up
    listed = client.get("/api/agent-tokens").json()[0]["agent"]
    assert listed["online"] is True and listed["node_id"] == out["node_id"]


def test_report_validation_and_mismatch(client: TestClient) -> None:
    token, _ = enrolled(client)
    mismatch = client.post(
        "/api/agent/report", json=report_body("zzzz-9999-wxyz"), headers=auth(token)
    )
    assert mismatch.status_code == 409
    broken = {**report_body(), "cpu_pct": "high"}
    assert client.post("/api/agent/report", json=broken, headers=auth(token)).status_code == 422
    huge = {**report_body(), "pad": "x" * 300000}
    assert client.post("/api/agent/report", json=huge, headers=auth(token)).status_code == 413


def test_sweep_offline_once_then_report_recovers(client: TestClient) -> None:
    token, out = enrolled(client)
    client.post("/api/agent/report", json=report_body(), headers=auth(token))
    with app_session() as s:
        seen = s.scalars(select(Agent)).one().last_seen_at
        assert seen is not None
        seen = seen.replace(tzinfo=UTC)
        assert agents.sweep_offline(s, seen + timedelta(seconds=90)) == 0
        late = seen + timedelta(seconds=91)
        assert agents.sweep_offline(s, late) == 1
        assert agents.sweep_offline(s, late + timedelta(seconds=30)) == 0
        results = s.scalars(select(CheckResult).order_by(CheckResult.id)).all()
        assert [r.state for r in results] == [CheckState.up, CheckState.down]
        assert results[1].detail == "no report for 91 s"
        events = s.scalars(select(NodeEvent).where(NodeEvent.kind == "down")).all()
        assert len(events) == 1 and events[0].node_id == out["node_id"]
    client.post("/api/agent/report", json=report_body(), headers=auth(token))
    with app_session() as s:
        assert s.scalars(select(Check)).one().last_state == CheckState.up
        assert s.scalars(select(NodeEvent).where(NodeEvent.kind == "up")).one()


def test_rate_limit_13th_report(client: TestClient) -> None:
    token, _ = enrolled(client)
    assert get_settings().agent_rate_per_min == 12
    codes = [
        client.post("/api/agent/report", json=report_body(), headers=auth(token)).status_code
        for _ in range(12)
    ]
    assert set(codes) == {202}
    res = client.post("/api/agent/report", json=report_body(), headers=auth(token))
    assert res.status_code == 429 and 1 <= int(res.headers["Retry-After"]) <= 60


def test_purge_metrics_and_run_due_skips_agent_checks(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    token, _ = enrolled(client)
    client.post("/api/agent/report", json=report_body(), headers=auth(token))
    now = datetime.now(UTC)
    with app_session() as s:
        agent = s.scalars(select(Agent)).one()
        s.add(AgentMetric(agent_id=agent.id, at=now - timedelta(days=31)))
        s.add(AgentMetric(agent_id=agent.id, at=now - timedelta(days=29)))
        s.commit()
        agent_rollups.rollup(s, now, 48)
        agents.purge_metrics(s, now, 48, 7, 30)
        # the 31 day old and 29 day old raw rows are rolled up first, then dropped; the
        # newest raw row (the report above) stays
        assert s.scalar(select(func.count()).select_from(AgentMetric)) == 1

    async def boom(_check):
        raise AssertionError("agent checks must not be probed")

    monkeypatch.setattr(scheduler, "run_probe", boom)

    import asyncio

    def factory() -> Session:
        return app_session()

    assert asyncio.run(scheduler.run_due(factory, now + timedelta(days=1))) == 0


def test_checks_api_rejects_agent_kind(client: TestClient) -> None:
    _, out = enrolled(client)
    body = {"kind": "agent", "target": "x"}
    assert client.post(f"/api/nodes/{out['node_id']}/checks", json=body).status_code == 422
    check_id = client.get(f"/api/nodes/{out['node_id']}/checks").json()[0]["id"]
    assert client.patch(f"/api/checks/{check_id}", json={"kind": "agent"}).status_code == 422
    assert client.patch(f"/api/checks/{check_id}", json={"alert_enabled": True}).status_code == 200
    assert client.post(f"/api/checks/{check_id}/run").status_code == 422


def _sample(at: datetime) -> dict:
    body = report_body()
    for k in ("agent_uid", "version", "public_ip"):
        body.pop(k)
    body["sent_at"] = at.isoformat()
    return body


def test_backlog_lands_at_sent_at_clamped_and_deduped(client: TestClient) -> None:
    token, _ = enrolled(client)
    now = datetime.now(UTC)
    days = get_settings().agent_metrics_days
    stamps = [now - timedelta(minutes=m) for m in (30, 20, 10)]
    backlog = [_sample(t) for t in stamps]
    backlog.append(_sample(now - timedelta(days=days + 5)))
    backlog.append(_sample(now + timedelta(hours=2)))
    body = {**report_body(), "backlog": backlog, "errors": ["collector: boom"]}
    res = client.post("/api/agent/report", json=body, headers=auth(token))
    assert res.status_code == 202, res.text
    with app_session() as s:
        ats = sorted(
            a.replace(tzinfo=UTC) if a.tzinfo is None else a
            for a in s.scalars(select(AgentMetric.at))
        )
        assert len(ats) == 6  # 5 backlog + the live sample
        for t in stamps:
            assert any(abs((a - t).total_seconds()) < 1 for a in ats)
        assert (now - ats[0]).total_seconds() >= days * 86400 - 5  # clamped up to retention
        assert ats[0] > now - timedelta(days=days, minutes=1)
        assert ats[-1] <= datetime.now(UTC) + timedelta(seconds=1)  # future clamped
    # replaying the same samples does not duplicate those that kept their own time
    client.post("/api/agent/report", json=body, headers=auth(token))
    with app_session() as s:
        for t in stamps:
            n = s.scalar(
                select(func.count(AgentMetric.id)).where(
                    AgentMetric.at.between(
                        t.replace(tzinfo=None) - timedelta(seconds=1),
                        t.replace(tzinfo=None) + timedelta(seconds=1),
                    )
                )
            )
            assert n == 1


def test_backlog_over_50_is_422(client: TestClient) -> None:
    token, _ = enrolled(client)
    now = datetime.now(UTC)
    body = {**report_body(), "backlog": [_sample(now - timedelta(seconds=i)) for i in range(51)]}
    assert client.post("/api/agent/report", json=body, headers=auth(token)).status_code == 422
    body = {**report_body(), "errors": ["x"] * 11}
    assert client.post("/api/agent/report", json=body, headers=auth(token)).status_code == 422
    body = {**report_body(), "errors": ["x" * 201]}
    assert client.post("/api/agent/report", json=body, headers=auth(token)).status_code == 422


def test_errors_visible_in_agents_list(client: TestClient) -> None:
    token, _ = enrolled(client)
    body = {**report_body(), "errors": ["report: HTTP 503", "collector: boom"]}
    assert client.post("/api/agent/report", json=body, headers=auth(token)).status_code == 202
    rows = client.get("/api/agents").json()
    assert rows[0]["errors"] == ["report: HTTP 503", "collector: boom"]
