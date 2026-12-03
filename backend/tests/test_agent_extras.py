from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient
from sqlalchemy import select
from test_agents import _reset_limits, app_session, auth, enrolled, report_body  # noqa: F401

from gridhaven.models import Agent, HealthItem, PendingUpdate


def iso(days: float) -> str:
    return (datetime.now(UTC) + timedelta(days=days, hours=1)).isoformat()


def post(client: TestClient, token: str, **extra):
    return client.post("/api/agent/report", json={**report_body(), **extra}, headers=auth(token))


def items(client: TestClient, node_id: int, kind: str | None = None) -> dict[str, dict]:
    rows = client.get(f"/api/health-items?node_id={node_id}").json()
    return {r["name"]: r for r in rows if kind is None or r["kind"] == kind}


def full(checked: str = "2030-01-01T00:00:00Z") -> dict:
    return {
        "containers": [
            {"name": "web", "image": "nginx", "state": "running", "health": "healthy"},
            {"name": "db", "image": "pg", "state": "running", "health": "unhealthy"},
        ],
        "units": [{"name": "nginx.service", "active": "active", "sub": "running"}],
        "certs": [{"host": "a.example", "port": 443, "expires_at": iso(20), "issuer": "CA"}],
        "updates": {
            "manager": "apt",
            "checked_at": checked,
            "items": [
                {
                    "package": "openssl",
                    "current_version": "1",
                    "new_version": "2",
                    "security": True,
                },
                {"package": "curl", "current_version": "1", "new_version": "2"},
            ],
        },
    }


def test_all_fields_create_rows(client: TestClient) -> None:
    token, out = enrolled(client)
    assert post(client, token, **full()).status_code == 202
    nid = out["node_id"]
    got = items(client, nid)
    assert {r["source"] for r in got.values()} == {"agent"}
    assert got["web"]["state"] == "ok"
    assert got["db"]["state"] == "degraded"
    assert got["nginx.service"]["kind"] == "unit"
    assert got["a.example:443"]["state"] == "warn"
    ups = client.get(f"/api/updates?node_id={nid}").json()
    assert {u["package"] for u in ups} == {"openssl", "curl"}
    assert all(u["source"] == "agent" for u in ups)
    summary = client.get("/api/updates/summary").json()
    assert summary[0]["total"] == 2 and summary[0]["security_count"] == 1
    with app_session() as s:
        agent = s.scalars(select(Agent)).one()
        assert not {"containers", "units", "updates", "certs"} & set(agent.last_report_json)


def test_pruning_and_absent_keys(client: TestClient) -> None:
    token, out = enrolled(client)
    post(client, token, **full())
    post(client, token, containers=[full()["containers"][0]], units=[])
    got = items(client, out["node_id"])
    assert set(got) == {"web", "a.example:443"}
    post(client, token, certs=[])
    assert set(items(client, out["node_id"])) == {"web"}


def test_manual_item_survives(client: TestClient) -> None:
    token, out = enrolled(client)
    res = client.post(
        "/api/health-items",
        json={
            "node_id": out["node_id"],
            "kind": "container",
            "name": "web",
            "data": {"health": "starting"},
        },
    )
    assert res.status_code == 201, res.text
    post(client, token, **full())
    post(client, token, containers=[])
    with app_session() as s:
        rows = s.scalars(select(HealthItem).where(HealthItem.name == "web")).all()
        assert [(r.source, r.data) for r in rows] == [("manual", {"health": "starting"})]


def test_states(client: TestClient) -> None:
    token, out = enrolled(client)
    post(
        client,
        token,
        units=[
            {"name": "a", "active": "failed", "sub": "failed"},
            {"name": "b", "active": "activating", "sub": "start"},
        ],
        containers=[
            {"name": "ex", "state": "exited", "health": "none"},
            {"name": "dd", "state": "dead", "health": "none"},
        ],
        certs=[
            {"host": "x.example", "port": 443, "error": "connection refused"},
            {"host": "y.example", "port": 443, "expires_at": iso(3)},
            {"host": "z.example", "port": 443, "expires_at": iso(20)},
        ],
    )
    got = items(client, out["node_id"])
    assert got["a"]["state"] == "degraded"
    assert got["b"]["state"] == "warn"
    assert got["ex"]["state"] == "warn"
    assert got["dd"]["state"] == "degraded"
    assert got["x.example:443"]["state"] == "degraded"
    assert "connection refused" in got["x.example:443"]["detail"]
    assert got["y.example:443"]["state"] == "degraded"
    assert got["z.example:443"]["state"] == "warn"


def test_updates_cache_prune_and_none(client: TestClient) -> None:
    token, out = enrolled(client)
    nid = out["node_id"]
    post(client, token, updates=full()["updates"])
    with app_session() as s:
        before = {r.id: r.updated_at for r in s.scalars(select(PendingUpdate))}
    post(client, token, updates=full()["updates"])
    with app_session() as s:
        assert {r.id: r.updated_at for r in s.scalars(select(PendingUpdate))} == before
    newer = {**full()["updates"], "checked_at": "2030-01-02T00:00:00Z"}
    newer["items"] = newer["items"][:1]
    post(client, token, updates=newer)
    assert [u["package"] for u in client.get(f"/api/updates?node_id={nid}").json()] == ["openssl"]
    post(client, token, updates={"manager": "none", "checked_at": "2030-01-03T00:00:00Z"})
    assert client.get(f"/api/updates?node_id={nid}").json() == []


def test_limits(client: TestClient) -> None:
    token, _ = enrolled(client)
    many = [{"name": f"c{i}", "health": "none"} for i in range(201)]
    assert post(client, token, containers=many).status_code == 422
    ups = {
        "manager": "apt",
        "checked_at": "2030-01-01T00:00:00Z",
        "items": [
            {"package": f"pkg-{i}", "current_version": "1.0.0-1", "new_version": "1.0.1-1"}
            for i in range(500)
        ],
    }
    assert post(client, token, updates=ups).status_code == 202
    assert post(client, token, pad="x" * 300_000).status_code == 413
