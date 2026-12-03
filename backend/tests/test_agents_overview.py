from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient

from gridhaven import agents
from gridhaven.db import SessionLocal, get_engine
from gridhaven.models import Agent, AgentMetric, AgentToken


def _make(client: TestClient, name: str, canvas_id: int | None = None) -> Agent:
    """An enrolled agent with its node and heartbeat check, created through the real logic."""
    with SessionLocal(bind=get_engine()) as s:
        token = AgentToken(name=name, token_hash=name * 8, prefix=name[:8], canvas_id=canvas_id)
        s.add(token)
        s.flush()
        agent = Agent(token_id=token.id, agent_uid=f"uid-{name}", name=name, hostname=name)
        s.add(agent)
        s.flush()
        agents.ensure_node(s, agent)
        s.refresh(agent)
        s.expunge(agent)
        return agent


def _seen(agent_id: int, ago: timedelta = timedelta(seconds=5), **metric) -> None:
    now = datetime.now(UTC)
    with SessionLocal(bind=get_engine()) as s:
        a = s.get(Agent, agent_id)
        a.last_seen_at = now - ago
        a.last_report_json = {"os": "Debian 12"}
        if metric:
            s.add(AgentMetric(agent_id=agent_id, at=now - ago, **metric))
        s.commit()


def _canvas(client: TestClient, name: str = "Lab") -> int:
    return client.post("/api/canvases", json={"name": name}).json()["id"]


def test_list_empty(client: TestClient) -> None:
    assert client.get("/api/agents").json() == []


def test_list_online_with_metrics(client: TestClient) -> None:
    cid = _canvas(client)
    a = _make(client, "alpha", cid)
    _seen(
        a.id,
        cpu_pct=12.5,
        mem_pct=40.0,
        disks_json=[{"mount": "/", "used_bytes": 10, "total_bytes": 100}],
        public_ip="203.0.113.5",
    )
    row = client.get("/api/agents").json()[0]
    assert row["name"] == "alpha" and row["online"] is True and row["os"] == "Debian 12"
    assert row["canvas_id"] == cid and row["node_id"] == a.node_id
    assert row["health"] == "ok" and row["problems"] == []
    assert row["latest"]["cpu_pct"] == 12.5 and row["latest"]["public_ip"] == "203.0.113.5"
    assert row["latest"]["disks"][0]["used_pct"] == 10.0


def test_latest_is_newest_metric(client: TestClient) -> None:
    a = _make(client, "alpha", _canvas(client))
    _seen(a.id, timedelta(minutes=5), cpu_pct=1.0)
    _seen(a.id, timedelta(seconds=5), cpu_pct=2.0)
    assert client.get("/api/agents").json()[0]["latest"]["cpu_pct"] == 2.0


def test_full_disk_warns(client: TestClient) -> None:
    a = _make(client, "alpha", _canvas(client))
    _seen(a.id, mem_pct=50.0, disks_json=[{"mount": "/var", "used_bytes": 95, "total_bytes": 100}])
    row = client.get("/api/agents").json()[0]
    assert row["health"] == "warn" and row["problems"] == ["disk /var 95%"]


def test_memory_warns(client: TestClient) -> None:
    a = _make(client, "alpha", _canvas(client))
    _seen(a.id, mem_pct=96.0)
    row = client.get("/api/agents").json()[0]
    assert row["health"] == "warn" and row["problems"] == ["memory 96%"]


def test_stale_is_degraded(client: TestClient) -> None:
    a = _make(client, "alpha", _canvas(client))
    _seen(a.id, timedelta(hours=1), cpu_pct=1.0)
    row = client.get("/api/agents").json()[0]
    assert row["health"] == "degraded" and row["problems"] == ["offline"] and not row["online"]


def test_never_reported_is_unknown(client: TestClient) -> None:
    _make(client, "alpha", _canvas(client))
    row = client.get("/api/agents").json()[0]
    assert row["health"] == "unknown" and row["problems"] == [] and row["latest"] is None


def test_sorted_by_severity_and_problems_filter(client: TestClient) -> None:
    cid = _canvas(client)
    ok, warn, dead, new = (_make(client, n, cid) for n in ("a-ok", "b-warn", "c-dead", "d-new"))
    _seen(ok.id, mem_pct=10.0)
    _seen(warn.id, mem_pct=99.0)
    _seen(dead.id, timedelta(hours=2), mem_pct=10.0)
    rows = client.get("/api/agents").json()
    assert [r["health"] for r in rows] == ["degraded", "warn", "unknown", "ok"]
    only = client.get("/api/agents", params={"problems": "true"}).json()
    assert [r["name"] for r in only] == ["c-dead", "b-warn"]
    assert new.id


def test_canvas_filter(client: TestClient) -> None:
    c1, c2 = _canvas(client, "One"), _canvas(client, "Two")
    _make(client, "alpha", c1)
    _make(client, "beta", c2)
    assert [r["name"] for r in client.get("/api/agents", params={"canvas_id": c2}).json()] == [
        "beta"
    ]


def test_node_endpoint_history_capped_and_ordered(client: TestClient) -> None:
    a = _make(client, "alpha", _canvas(client))
    now = datetime.now(UTC)
    with SessionLocal(bind=get_engine()) as s:
        for i in range(700):
            s.add(
                AgentMetric(agent_id=a.id, at=now - timedelta(minutes=2 * i + 1), cpu_pct=float(i))
            )
        s.add(AgentMetric(agent_id=a.id, at=now - timedelta(days=3), cpu_pct=-1.0))
        s.commit()
    _seen(a.id, cpu_pct=1.0)
    res = client.get(f"/api/nodes/{a.node_id}/agent")
    assert res.status_code == 200
    body = res.json()
    ats = [p["at"] for p in body["history"]]
    assert 0 < len(ats) <= 288 and ats == sorted(ats)
    assert all(p["cpu_pct"] != -1.0 for p in body["history"])
    assert body["node_id"] == a.node_id and body["latest"]["cpu_pct"] == 1.0


def test_node_endpoint_404_for_plain_node(client: TestClient) -> None:
    cid = _canvas(client)
    nid = client.post(f"/api/canvases/{cid}/nodes", json={"type": "vm", "label": "x"}).json()["id"]
    res = client.get(f"/api/nodes/{nid}/agent")
    assert res.status_code == 404 and res.json()["detail"] == "Not an agent node"


def test_share_key_reads_and_anonymous_is_rejected(client: TestClient) -> None:
    a = _make(client, "alpha", _canvas(client))
    _seen(a.id, cpu_pct=1.0)
    key = client.post("/api/share").json()["key"]
    client.cookies.clear()
    assert client.get("/api/agents").status_code == 401
    assert client.get("/api/agents", params={"share": key}).status_code == 200
    assert client.get(f"/api/nodes/{a.node_id}/agent", params={"share": key}).status_code == 200
    assert client.get(f"/api/nodes/{a.node_id}/agent").status_code == 401
