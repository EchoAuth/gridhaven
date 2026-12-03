from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event

from gridhaven.api import services
from gridhaven.db import SessionLocal, get_engine
from gridhaven.models import Check, CheckResult, CheckState

NOW = datetime(2026, 3, 10, 12, 30, tzinfo=UTC)


@pytest.fixture(autouse=True)
def frozen(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(services, "_now", lambda: NOW)


def canvas(client: TestClient, name: str = "Lab") -> int:
    return client.post("/api/canvases", json={"name": name}).json()["id"]


def node(client: TestClient, cid: int, label: str, ip: str = "") -> int:
    body = {"type": "vm", "label": label, "ip": ip}
    return client.post(f"/api/canvases/{cid}/nodes", json=body).json()["id"]


def check(client: TestClient, nid: int, **kw) -> int:
    body = {"kind": "icmp", "target": "h.test"} | kw
    res = client.post(f"/api/nodes/{nid}/checks", json=body)
    assert res.status_code == 201, res.text
    return res.json()["id"]


def results(check_id: int, items: list[tuple[timedelta, CheckState]], **kw) -> None:
    with SessionLocal(bind=get_engine()) as s:
        for ago, state in items:
            s.add(CheckResult(check_id=check_id, at=NOW - ago, state=state, **kw))
        s.commit()


def set_state(check_id: int, state: CheckState) -> None:
    with SessionLocal(bind=get_engine()) as s:
        s.get(Check, check_id).last_state = state
        s.commit()


H = timedelta(hours=1)
D = timedelta(days=1)
U, X, N = CheckState.up, CheckState.down, CheckState.unknown


def test_requires_session(anon_client: TestClient) -> None:
    assert anon_client.get("/api/services").status_code == 401


def test_empty(client: TestClient) -> None:
    assert client.get("/api/services").json() == []


def test_uptime_windows_and_unknown_excluded(client: TestClient) -> None:
    c = check(client, node(client, canvas(client), "a"))
    results(
        c,
        [
            (timedelta(minutes=10), U),
            (timedelta(minutes=20), U),
            (timedelta(minutes=30), X),
            (timedelta(minutes=40), N),
            (3 * D, U),
            (3 * D + H, U),
            (20 * D, X),
            (20 * D + H, X),
            (40 * D, U),
        ],
    )
    row = client.get("/api/services").json()[0]
    up = row["uptime"]
    assert up["h24"]["samples"] == 3 and up["h24"]["pct"] == pytest.approx(66.667, abs=0.01)
    assert up["h24"]["coverage_s"] == 40 * 60
    assert up["d7"]["samples"] == 5 and up["d7"]["pct"] == pytest.approx(80.0)
    assert up["d7"]["coverage_s"] == int((3 * D + H).total_seconds())
    assert up["d30"]["samples"] == 7 and up["d30"]["pct"] == pytest.approx(4 / 7 * 100, abs=0.01)
    assert up["d30"]["coverage_s"] == int((20 * D + H).total_seconds())


def test_pct_null_without_samples_and_coverage_capped(client: TestClient) -> None:
    a = check(client, node(client, canvas(client), "a"))
    b = check(client, node(client, 1, "b"))
    results(a, [(timedelta(minutes=5), N), (23 * H, N)])
    rows = {r["check_id"]: r for r in client.get("/api/services").json()}
    assert rows[a]["uptime"]["h24"] == {"pct": None, "samples": 0, "coverage_s": 23 * 3600}
    assert rows[b]["uptime"]["d30"] == {"pct": None, "samples": 0, "coverage_s": 0}
    results(b, [(23 * H + timedelta(minutes=59), U), (29 * D, U)])
    row = next(r for r in client.get("/api/services").json() if r["check_id"] == b)
    assert row["uptime"]["h24"]["coverage_s"] <= 24 * 3600
    assert row["uptime"]["d30"]["coverage_s"] == 29 * 86400
    assert row["uptime"]["d30"]["pct"] == 100.0


def test_history_buckets(client: TestClient) -> None:
    c = check(client, node(client, canvas(client), "a"))
    results(
        c,
        [
            (timedelta(minutes=5), U),  # 12:25 -> bucket 23
            (timedelta(minutes=45), U),  # 11:45 -> bucket 22, up
            (timedelta(minutes=50), X),  # 11:40 -> bucket 22, down wins
            (3 * H, N),  # 09:30 -> bucket 20, unknown only: none
            (23 * H + timedelta(minutes=20), X),  # 13:10 prev day... 13:10 -> bucket 0
            (24 * H, U),  # before the window
        ],
    )
    hist = client.get("/api/services").json()[0]["history"]
    assert len(hist) == 24
    assert hist[23]["start"].startswith("2026-03-10T12:00:00")
    assert hist[0]["start"].startswith("2026-03-09T13:00:00")
    states = [b["state"] for b in hist]
    assert states[23] == "up" and states[22] == "down" and states[20] == "none"
    assert states[0] == "down"
    assert states.count("none") == 21


def test_row_fields_and_last_result(client: TestClient) -> None:
    cid = canvas(client, "Rack")
    zid = client.post(
        f"/api/canvases/{cid}/zones",
        json={"name": "DMZ", "x": 0, "y": 0, "width": 100, "height": 100},
    ).json()["id"]
    nid = node(client, cid, "web", ip="10.0.0.5")
    client.patch(f"/api/nodes/{nid}", json={"zone_id": zid})
    c = check(client, nid, kind="tcp", target="10.0.0.5", port=443)
    results(c, [(H, U)], latency_ms=3.5, detail="old")
    with SessionLocal(bind=get_engine()) as s:
        s.add(
            CheckResult(
                check_id=c,
                at=NOW - timedelta(minutes=1),
                state=X,
                latency_ms=None,
                detail="refused",
            )
        )
        s.commit()
    set_state(c, X)
    row = client.get("/api/services").json()[0]
    assert row["node_name"] == "web" and row["node_ip"] == "10.0.0.5"
    assert row["canvas_name"] == "Rack" and row["canvas_id"] == cid
    assert row["zone_id"] == zid and row["zone_name"] == "DMZ"
    assert row["kind"] == "tcp" and row["port"] == 443 and row["state"] == "down"
    assert row["last_latency_ms"] is None and row["last_detail"] == "refused"
    assert row["last_at"].endswith("Z") or "+00:00" in row["last_at"]
    assert row["enabled"] is True and row["interval_s"] == 60


def test_no_results_row(client: TestClient) -> None:
    check(client, node(client, canvas(client), "a"))
    row = client.get("/api/services").json()[0]
    assert row["last_at"] is None and row["last_latency_ms"] is None
    assert row["last_detail"] == "" and row["node_ip"] is None and row["zone_id"] is None
    assert row["state"] == "unknown"


def test_filters_and_ordering(client: TestClient) -> None:
    c1, c2 = canvas(client, "One"), canvas(client, "Two")
    zed = check(client, node(client, c1, "zed", "192.168.1.9"), target="zed.test")
    alpha = check(client, node(client, c1, "Alpha"), kind="tcp", target="alpha.lan", port=22)
    beta = check(client, node(client, c2, "beta"), kind="http", target="http://Beta.test")
    beta2 = check(client, node(client, c2, "aaa"), target="aaa.test")
    set_state(zed, X)
    set_state(beta, X)
    set_state(alpha, U)

    def ids(**params) -> list[int]:
        res = client.get("/api/services", params=params)
        assert res.status_code == 200
        return [r["check_id"] for r in res.json()]

    assert ids() == [beta, zed, beta2, alpha]  # down first, then name, then id
    assert ids(canvas_id=c1) == [zed, alpha]
    assert ids(canvas_id=999) == []
    assert ids(state="down") == [beta, zed]
    assert ids(state="up") == [alpha]
    assert ids(state="unknown") == [beta2]
    assert ids(kind="tcp") == [alpha]
    assert ids(q="BETA") == [beta]
    assert ids(q="192.168") == [zed]
    assert ids(q="alpha.lan") == [alpha]
    assert ids(q="ALPHA") == [alpha]
    assert ids(q="nope") == []
    assert ids(canvas_id=c2, state="down", kind="http", q="beta") == [beta]
    assert client.get("/api/services", params={"state": "bogus"}).status_code == 422


def _count_queries(client: TestClient, n_checks: int) -> int:
    cid = canvas(client, f"C{n_checks}")
    for i in range(n_checks):
        c = check(client, node(client, cid, f"n{i}"))
        results(c, [(timedelta(minutes=5), U), (2 * D, X)])
    count = 0

    def bump(*_args) -> None:
        nonlocal count
        count += 1

    engine = get_engine()
    event.listen(engine, "before_cursor_execute", bump)
    try:
        res = client.get("/api/services", params={"canvas_id": cid})
    finally:
        event.remove(engine, "before_cursor_execute", bump)
    assert len(res.json()) == n_checks
    return count


def test_query_count_is_constant(client: TestClient) -> None:
    few = _count_queries(client, 3)
    many = _count_queries(client, 30)
    assert few == many


def test_agent_flag_true_for_heartbeat_row(client: TestClient) -> None:
    from gridhaven import agents
    from gridhaven.models import Agent, AgentToken

    cid = canvas(client)
    plain = check(client, node(client, cid, "plain"))
    with SessionLocal(bind=get_engine()) as s:
        token = AgentToken(name="hb", token_hash="h" * 64, prefix="hbhbhbhb", canvas_id=cid)
        s.add(token)
        s.flush()
        agent = Agent(token_id=token.id, agent_uid="uid-hb", name="hb", hostname="hb")
        s.add(agent)
        s.flush()
        agents.ensure_node(s, agent)
    rows = {r["check_id"]: r for r in client.get("/api/services").json()}
    assert rows[plain]["agent"] is False
    heartbeat = [r for r in rows.values() if r["kind"] == "agent"]
    assert len(heartbeat) == 1 and heartbeat[0]["agent"] is True
