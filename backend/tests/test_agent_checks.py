import asyncio
from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient
from sqlalchemy import select
from test_agents import _reset_limits, app_session, auth, enrolled, report_body  # noqa: F401

from gridhaven import agents
from gridhaven.checks import events, scheduler
from gridhaven.checks.probes import ProbeResult
from gridhaven.models import (
    Agent,
    Alert,
    AlertKind,
    AlertTarget,
    Check,
    CheckKind,
    CheckResult,
    CheckState,
)

WEB = {
    "key": "https://a.example/health|status=200",
    "kind": "http",
    "target": "https://a.example/health",
    "expect_status": 200,
    "state": "up",
    "latency_ms": 12.5,
    "detail": "HTTP 200",
}
DB = {
    "key": "tcp://db.example:5432",
    "kind": "tcp",
    "target": "db.example",
    "port": 5432,
    "state": "down",
    "latency_ms": None,
    "detail": "connection refused",
}


def post(client: TestClient, token: str, **extra):
    return client.post("/api/agent/report", json={**report_body(), **extra}, headers=auth(token))


def agent_checks(client: TestClient, node_id: int) -> dict[str, dict]:
    rows = client.get(f"/api/nodes/{node_id}/checks").json()
    return {r["remote_key"]: r for r in rows if r["source"] == "agent"}


def test_report_creates_checks_and_results(client: TestClient) -> None:
    token, out = enrolled(client)
    assert post(client, token, checks=[WEB, DB]).status_code == 202
    got = agent_checks(client, out["node_id"])
    assert set(got) == {WEB["key"], DB["key"]}
    web, db = got[WEB["key"]], got[DB["key"]]
    assert web["kind"] == "http" and web["expect_status"] == 200 and web["last_state"] == "up"
    assert db["kind"] == "tcp" and db["port"] == 5432 and db["last_state"] == "down"
    assert web["interval_s"] == 30 and web["timeout_s"] == 5
    for row, state in ((web, "up"), (db, "down")):
        res = client.get(f"/api/checks/{row['id']}/results").json()
        assert len(res) == 1 and res[0]["state"] == state
    assert res[0]["detail"] == "connection refused"
    with app_session() as s:
        agent = s.scalars(select(Agent)).one()
        assert "checks" not in agent.last_report_json


def test_second_report_adds_history_without_duplicates(client: TestClient) -> None:
    token, out = enrolled(client)
    post(client, token, checks=[WEB])
    post(client, token, checks=[{**WEB, "latency_ms": 20.0}])
    got = agent_checks(client, out["node_id"])
    assert len(got) == 1
    res = client.get(f"/api/checks/{got[WEB['key']]['id']}/results").json()
    assert len(res) == 2


def test_state_change_publishes_and_alerts(client: TestClient) -> None:
    token, out = enrolled(client)
    post(client, token, checks=[WEB])
    cid = agent_checks(client, out["node_id"])[WEB["key"]]["id"]
    with app_session() as s:
        s.add(AlertTarget(name="log", kind=AlertKind.log))
        s.commit()
    res = client.patch(f"/api/checks/{cid}", json={"alert_enabled": True, "alert_threshold": 1})
    assert res.status_code == 200, res.text
    q = events.subscribe()
    try:
        post(client, token, checks=[{**WEB, "state": "down", "latency_ms": None}])
        seen = []
        while not q.empty():
            seen.append(q.get_nowait())
    finally:
        events.unsubscribe(q)
    assert any(
        e.get("type") == "check_state" and e["check_id"] == cid and e["state"] == "down"
        for e in seen
    )
    with app_session() as s:
        assert len(s.scalars(select(Alert)).all()) == 1


def test_empty_list_prunes_and_absent_keeps(client: TestClient) -> None:
    token, out = enrolled(client)
    post(client, token, checks=[WEB, DB])
    post(client, token, checks=[WEB])
    assert set(agent_checks(client, out["node_id"])) == {WEB["key"]}
    post(client, token)
    assert set(agent_checks(client, out["node_id"])) == {WEB["key"]}
    post(client, token, checks=[])
    assert agent_checks(client, out["node_id"]) == {}
    rows = client.get(f"/api/nodes/{out['node_id']}/checks").json()
    assert [r["kind"] for r in rows] == ["agent"]  # the heartbeat stays


def test_server_checks_survive_pruning(client: TestClient) -> None:
    token, out = enrolled(client)
    made = client.post(
        f"/api/nodes/{out['node_id']}/checks", json={"kind": "tcp", "target": "x", "port": 22}
    )
    assert made.json()["source"] == "server" and made.json()["remote_key"] is None
    post(client, token, checks=[])
    assert len(client.get(f"/api/nodes/{out['node_id']}/checks").json()) == 2


def test_changed_probe_fields_update_in_place(client: TestClient) -> None:
    token, out = enrolled(client)
    post(client, token, checks=[WEB])
    post(client, token, checks=[{**WEB, "target": "https://b.example/health"}])
    got = agent_checks(client, out["node_id"])
    assert len(got) == 1 and got[WEB["key"]]["target"] == "https://b.example/health"


def test_disabled_check_is_not_recorded(client: TestClient) -> None:
    token, out = enrolled(client)
    post(client, token, checks=[WEB])
    cid = agent_checks(client, out["node_id"])[WEB["key"]]["id"]
    assert client.patch(f"/api/checks/{cid}", json={"enabled": False}).status_code == 200
    post(client, token, checks=[WEB])
    assert len(client.get(f"/api/checks/{cid}/results").json()) == 1


def test_scheduler_skips_agent_checks(client: TestClient, monkeypatch) -> None:
    token, out = enrolled(client)
    post(client, token, checks=[WEB, DB])
    calls: list[Check] = []

    async def fake(check: Check) -> ProbeResult:
        calls.append(check)
        return ProbeResult(CheckState.up)

    monkeypatch.setattr(scheduler, "run_probe", fake)
    now = datetime.now(UTC) + timedelta(days=1)
    asyncio.run(scheduler.run_due(app_session, now))
    assert calls == []
    with app_session() as s:
        assert s.scalars(select(Check).where(Check.source == "agent")).all()


def test_patch_and_run_now_rules(client: TestClient) -> None:
    token, out = enrolled(client)
    post(client, token, checks=[WEB])
    cid = agent_checks(client, out["node_id"])[WEB["key"]]["id"]
    for body in ({"target": "https://c.example"}, {"interval_s": 120}, {"keyword": "x"}):
        assert client.patch(f"/api/checks/{cid}", json=body).status_code == 422
    ok = client.patch(f"/api/checks/{cid}", json={"alert_enabled": True, "enabled": True})
    assert ok.status_code == 200 and ok.json()["alert_enabled"] is True
    run = client.post(f"/api/checks/{cid}/run")
    assert run.status_code == 422 and "run by the agent" in run.text
    assert client.delete(f"/api/checks/{cid}").status_code == 204


def test_offline_sweep_marks_unknown_once(client: TestClient) -> None:
    token, out = enrolled(client)
    post(client, token, checks=[WEB, DB])
    with app_session() as s:
        seen = s.scalars(select(Agent)).one().last_seen_at
        assert seen is not None
        late = seen.replace(tzinfo=UTC) + timedelta(seconds=91)
        assert agents.sweep_offline(s, late) == 1
        assert agents.sweep_offline(s, late + timedelta(seconds=30)) == 0
    got = agent_checks(client, out["node_id"])
    assert {r["last_state"] for r in got.values()} == {"unknown"}
    with app_session() as s:
        for cid in (r["id"] for r in got.values()):
            rows = s.scalars(
                select(CheckResult).where(CheckResult.check_id == cid).order_by(CheckResult.id)
            ).all()
            assert [r.state for r in rows][-1] == CheckState.unknown
            assert len(rows) == 2 and rows[-1].detail == "agent offline"
    post(client, token, checks=[WEB, DB])
    assert agent_checks(client, out["node_id"])[WEB["key"]]["last_state"] == "up"


def test_malformed_item_and_oversized_list_are_422(client: TestClient) -> None:
    token, _ = enrolled(client)
    assert post(client, token, checks=[{**WEB, "state": "maybe"}]).status_code == 422
    assert post(client, token, checks=[{**WEB, "kind": "icmp"}]).status_code == 422
    assert post(client, token, checks=[{"kind": "tcp"}]).status_code == 422
    many = [{**DB, "key": f"tcp://h{i}.example:1"} for i in range(21)]
    assert post(client, token, checks=many).status_code == 422
    assert post(client, token, checks=many[:20]).status_code == 202


def test_kind_enum_matches_model() -> None:
    assert {CheckKind.tcp.value, CheckKind.http.value} == {"tcp", "http"}
