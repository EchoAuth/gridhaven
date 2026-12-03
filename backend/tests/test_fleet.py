from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient
from sqlalchemy import event, select

from gridhaven import agents
from gridhaven.db import SessionLocal, get_engine
from gridhaven.models import (
    Agent,
    AgentMetric,
    AgentMetricRollup,
    AgentToken,
    Canvas,
    HealthItem,
    HealthKind,
    Node,
    PendingUpdate,
)


def _canvas_id() -> int:
    with SessionLocal(bind=get_engine()) as s:
        found = s.scalar(select(Canvas.id).limit(1))
        if found is None:
            canvas = Canvas(name="Lab")
            s.add(canvas)
            s.commit()
            found = canvas.id
        return found


def _make(name: str, tags: list[str] | None = None, canvas_id: int | None = None) -> Agent:
    canvas_id = canvas_id or _canvas_id()
    with SessionLocal(bind=get_engine()) as s:
        token = AgentToken(
            name=name, token_hash=name * 8, prefix=name[:8], canvas_id=canvas_id, tags=tags or []
        )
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


def _get(client: TestClient, **params) -> dict:
    res = client.get("/api/fleet", params=params)
    assert res.status_code == 200, res.text
    return res.json()


def test_empty(client: TestClient) -> None:
    assert _get(client) == {
        "counters": {
            "total": 0,
            "online": 0,
            "offline": 0,
            "problems": 0,
            "need_updates": 0,
            "outdated": 0,
        },
        "rows": [],
    }


def test_rows_latest_and_sort(client: TestClient) -> None:
    a = _make("alpha")
    b = _make("bravo")
    _seen(
        a.id,
        cpu_pct=12.5,
        mem_pct=40.0,
        load1=0.7,
        uptime_s=900,
        disks_json=[
            {"mount": "/", "used_bytes": 10, "total_bytes": 100},
            {"mount": "/data", "used_bytes": 95, "total_bytes": 100},
        ],
    )
    _seen(b.id, cpu_pct=1.0, mem_pct=2.0)
    with SessionLocal(bind=get_engine()) as s:
        # bravo is old enough to be offline, so it sorts first (degraded)
        s.get(Agent, b.id).last_seen_at = datetime.now(UTC) - timedelta(days=1)
        s.commit()
    data = _get(client)
    names = [r["name"] for r in data["rows"]]
    assert names == ["bravo", "alpha"]
    row = data["rows"][1]
    assert row["cpu_pct"] == 12.5 and row["mem_pct"] == 40.0 and row["load1"] == 0.7
    assert row["uptime_s"] == 900 and row["disk_pct"] == 95.0
    assert row["health"] == "warn" and row["node_id"] == a.node_id
    assert row["containers_up"] is None and row["containers_total"] is None
    assert row["cert_days_min"] is None and row["updates_pending"] == 0
    assert data["counters"] == {
        "total": 2,
        "online": 1,
        "offline": 1,
        "problems": 2,
        "need_updates": 0,
        "outdated": 0,
    }


def test_spark_buckets(client: TestClient) -> None:
    a = _make("alpha")
    _seen(a.id, cpu_pct=50.0, mem_pct=20.0)
    now = datetime.now(UTC)
    with SessionLocal(bind=get_engine()) as s:
        s.add(
            AgentMetric(agent_id=a.id, at=now - timedelta(minutes=30), cpu_pct=30.0, mem_pct=10.0)
        )
        s.add(
            AgentMetric(agent_id=a.id, at=now - timedelta(minutes=40), cpu_pct=10.0, mem_pct=30.0)
        )
        s.add(
            AgentMetricRollup(
                agent_id=a.id,
                bucket_s=300,
                at=now - timedelta(hours=5, minutes=30),
                samples=3,
                cpu_avg=77.0,
                mem_avg=66.0,
            )
        )
        s.commit()
    spark = _get(client)["rows"][0]["spark"]
    assert len(spark["cpu"]) == 24 and len(spark["mem"]) == 24
    # the sample 5 s ago and the ones 30 and 40 min ago share the last bucket
    assert spark["cpu"][23] == (50.0 + 30.0 + 10.0) / 3
    assert spark["mem"][23] == (20.0 + 10.0 + 30.0) / 3
    assert spark["cpu"][18] == 77.0 and spark["mem"][18] == 66.0
    assert [v for i, v in enumerate(spark["cpu"]) if i not in (18, 23)] == [None] * 22


def test_containers_certs_updates(client: TestClient) -> None:
    a = _make("alpha")
    _seen(a.id, cpu_pct=1.0)
    exp = datetime.now(UTC) + timedelta(days=10)
    with SessionLocal(bind=get_engine()) as s:
        for name, state in (("a", "running"), ("b", "running"), ("c", "exited")):
            s.add(
                HealthItem(
                    node_id=a.node_id,
                    kind=HealthKind.container,
                    name=name,
                    source="agent",
                    data={"state": state},
                )
            )
        # a manual container and a later cert must not count
        s.add(HealthItem(node_id=a.node_id, kind=HealthKind.container, name="m", data={}))
        for name, days in (("near", 10), ("far", 90)):
            s.add(
                HealthItem(
                    node_id=a.node_id,
                    kind=HealthKind.cert,
                    name=name,
                    source="agent",
                    data={"expires_at": (exp + timedelta(days=days - 10)).isoformat()},
                )
            )
        s.add(
            HealthItem(node_id=a.node_id, kind=HealthKind.cert, name="bad", source="agent", data={})
        )
        for i in range(3):
            s.add(
                PendingUpdate(node_id=a.node_id, package=f"p{i}", security=i == 0, source="agent")
            )
        s.commit()
    row = _get(client)["rows"][0]
    assert (row["containers_up"], row["containers_total"]) == (2, 3)
    assert row["cert_days_min"] == 10
    assert (row["updates_pending"], row["updates_security"]) == (3, 1)
    assert _get(client)["counters"]["need_updates"] == 1


def test_expired_cert_is_negative(client: TestClient) -> None:
    a = _make("alpha")
    _seen(a.id)
    with SessionLocal(bind=get_engine()) as s:
        s.add(
            HealthItem(
                node_id=a.node_id,
                kind=HealthKind.cert,
                name="old",
                source="agent",
                data={"expires_at": (datetime.now(UTC) - timedelta(days=3, hours=2)).isoformat()},
            )
        )
        s.commit()
    assert _get(client)["rows"][0]["cert_days_min"] == -4


def test_filters(client: TestClient) -> None:
    cid = client.post("/api/canvases", json={"name": "Lab"}).json()["id"]
    zid = client.post(f"/api/canvases/{cid}/zones", json={"name": "Rack A"}).json()["id"]
    a = _make("alpha", tags=["web", "prod"], canvas_id=cid)
    b = _make("bravo", tags=["db"], canvas_id=cid)
    c = _make("charlie", tags=["web"], canvas_id=cid)
    _seen(a.id, cpu_pct=1.0)
    _seen(
        b.id,
        cpu_pct=1.0,
        mem_pct=97.0,
        disks_json=[{"mount": "/", "used_bytes": 99, "total_bytes": 100}],
    )
    _seen(c.id, ago=timedelta(days=1), cpu_pct=1.0)
    with SessionLocal(bind=get_engine()) as s:
        s.get(Node, a.node_id).zone_id = zid
        s.commit()

    def names(**p) -> list[str]:
        return [r["name"] for r in _get(client, **p)["rows"]]

    assert names(tag="web") == ["charlie", "alpha"]
    assert _get(client, tag="web")["counters"]["total"] == 2
    assert names(tag="we") == []
    rows = _get(client, zone_id=zid)["rows"]
    assert [r["name"] for r in rows] == ["alpha"] and rows[0]["zone_name"] == "Rack A"
    assert rows[0]["tags"] == ["web", "prod"] and rows[0]["zone_id"] == zid
    assert names(status="offline") == ["charlie"]
    assert names(status="online") == ["bravo", "alpha"]
    assert names(status="ok") == ["alpha"]
    assert names(status="warn") == ["bravo"]
    assert names(status="degraded") == ["charlie"]
    assert names(status="unknown") == []
    assert names(problems="true") == ["charlie", "bravo"]
    only = _get(client, problems="true")["counters"]
    assert only == {
        "total": 2,
        "online": 1,
        "offline": 1,
        "problems": 2,
        "need_updates": 0,
        "outdated": 0,
    }
    assert client.get("/api/fleet", params={"status": "bogus"}).status_code == 422


def test_auth_and_share_key(client: TestClient) -> None:
    a = _make("alpha")
    _seen(a.id, cpu_pct=1.0)
    key = client.post("/api/share").json()["key"]
    client.cookies.clear()
    assert client.get("/api/fleet").status_code == 401
    assert client.get("/api/fleet", params={"share": key}).status_code == 200


def test_query_count_is_flat(client: TestClient) -> None:
    for i in range(20):
        a = _make(f"host{i:02d}", tags=["t"])
        _seen(a.id, cpu_pct=float(i), mem_pct=1.0)
    statements: list[str] = []

    def count(conn, cursor, statement, *_args) -> None:  # type: ignore[no-untyped-def]
        statements.append(statement)

    engine = get_engine()
    event.listen(engine, "before_cursor_execute", count)
    try:
        data = _get(client)
    finally:
        event.remove(engine, "before_cursor_execute", count)
    assert len(data["rows"]) == 20
    selects = statements
    assert len(selects) <= 10, selects
