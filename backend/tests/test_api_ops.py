from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from gridhaven.api import ops

NOW = datetime(2026, 6, 1, 12, 0, tzinfo=UTC)


@pytest.fixture(autouse=True)
def frozen(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(ops, "_now", lambda: NOW)


def canvas(client: TestClient, name: str = "Lab") -> int:
    return client.post("/api/canvases", json={"name": name}).json()["id"]


def node(client: TestClient, cid: int, label: str) -> int:
    body = {"type": "server", "label": label}
    return client.post(f"/api/canvases/{cid}/nodes", json=body).json()["id"]


def ago(hours: float) -> str:
    return (NOW - timedelta(hours=hours)).isoformat()


def backup(client: TestClient, nid: int, name: str, status: str, hours: float | None, **kw):
    body = {"node_id": nid, "name": name, "last_status": status}
    if hours is not None:
        body["last_run_at"] = ago(hours)
    return client.post("/api/backups", json=body | kw)


def test_requires_session(anon_client: TestClient) -> None:
    for path in ("/api/backups", "/api/backups/summary", "/api/ups", "/api/updates"):
        assert anon_client.get(path).status_code == 401
    assert anon_client.get("/api/updates/summary").status_code == 401
    assert anon_client.post("/api/backups", json={}).status_code == 401
    assert anon_client.patch("/api/ups/1", json={}).status_code == 401
    assert anon_client.delete("/api/updates/1").status_code == 401
    for kind in ("backups", "ups", "updates"):
        url = f"/api/nodes/1/{kind}/observations"
        assert anon_client.post(url, json={}).status_code == 401


def test_backup_states_and_problems(client: TestClient) -> None:
    nid = node(client, canvas(client), "nas")
    backup(client, nid, "a", "success", 5)
    backup(client, nid, "b", "success", 30)
    backup(client, nid, "c", "failed", 2)
    backup(client, nid, "d", "unknown", None)
    rows = {r["name"]: r for r in client.get("/api/backups").json()}
    assert {k: v["state"] for k, v in rows.items()} == {
        "a": "ok",
        "b": "warn",
        "c": "failed",
        "d": "unknown",
    }
    assert rows["a"]["age_hours"] == 5.0 and rows["d"]["age_hours"] is None
    assert rows["a"]["node_label"] == "nas" and rows["a"]["source"] == "manual"
    problems = client.get("/api/backups", params={"problems": "true"}).json()
    assert {r["name"] for r in problems} == {"b", "c"}


def test_backup_crud_and_errors(client: TestClient) -> None:
    nid = node(client, canvas(client), "nas")
    res = backup(client, nid, "x", "success", 1, last_size_bytes=10)
    assert res.status_code == 201
    jid = res.json()["id"]
    assert backup(client, nid, "x", "success", 1).status_code == 409
    other = backup(client, nid, "y", "success", 1).json()["id"]
    assert client.patch(f"/api/backups/{other}", json={"name": "x"}).status_code == 409
    assert client.patch(f"/api/backups/{jid}", json={"source": "restic"}).status_code == 422
    assert client.patch(f"/api/backups/{jid}", json={"name": None}).status_code == 422
    assert client.patch(f"/api/backups/{jid}", json={"max_age_hours": -1}).status_code == 422
    res = client.patch(f"/api/backups/{jid}", json={"last_status": "failed"})
    assert res.json()["state"] == "failed"
    assert backup(client, 9999, "z", "success", 1).status_code == 404
    assert backup(client, nid, "n", "success", 1, last_size_bytes=-1).status_code == 422
    assert client.delete(f"/api/backups/{jid}").status_code == 204
    assert client.delete(f"/api/backups/{jid}").status_code == 404


def test_backup_filters_and_summary(client: TestClient) -> None:
    c1, c2 = canvas(client, "A"), canvas(client, "B")
    n1, n2, n3 = node(client, c1, "nas"), node(client, c1, "pve"), node(client, c2, "other")
    backup(client, n1, "a", "success", 5)
    backup(client, n1, "b", "failed", 3)
    backup(client, n2, "c", "success", 50)
    backup(client, n3, "d", "success", 1)
    assert len(client.get("/api/backups", params={"canvas_id": c1}).json()) == 3
    assert len(client.get("/api/backups", params={"node_id": n3}).json()) == 1
    summary = client.get("/api/backups/summary", params={"canvas_id": c1}).json()
    assert [(s["node_label"], s["jobs"], s["worst_state"]) for s in summary] == [
        ("nas", 2, "failed"),
        ("pve", 1, "warn"),
    ]
    assert summary[0]["newest_success_at"].startswith("2026-06-01T07:00:00")


def test_backup_ingest(client: TestClient) -> None:
    nid = node(client, canvas(client), "nas")
    backup(client, nid, "nightly", "success", 1)
    url = f"/api/nodes/{nid}/backups/observations"
    items = [{"name": "nightly", "last_status": "success", "last_run_at": ago(2)}]
    res = client.post(url, json={"source": "restic", "items": items})
    assert res.json() == {"created": 1, "updated": 0, "removed": 0}
    res = client.post(url, json={"source": "restic", "items": items})
    assert res.json() == {"created": 0, "updated": 1, "removed": 0}
    assert len(client.get("/api/backups").json()) == 2
    assert client.post(url, json={"source": "manual", "items": []}).status_code == 422
    assert client.post(url, json={"source": " ", "items": []}).status_code == 422
    assert (
        client.post(
            "/api/nodes/999/backups/observations", json={"source": "x", "items": []}
        ).status_code
        == 404
    )


def test_ups(client: TestClient) -> None:
    nid = node(client, canvas(client), "nas")

    def add(**kw):
        return client.post("/api/ups", json={"node_id": nid, "name": "u"} | kw)

    res = add(runtime_s=300, load_pct=20)
    assert res.status_code == 201 and res.json()["state"] == "warn"
    uid = res.json()["id"]
    assert add().status_code == 409
    assert add(name="v", load_pct=101).status_code == 422
    assert add(name="v", battery_pct=-1).status_code == 422
    assert add(name="v", runtime_s=-5).status_code == 422
    res = client.patch(f"/api/ups/{uid}", json={"on_battery": True})
    assert res.json()["state"] == "on_battery"
    res = client.patch(f"/api/ups/{uid}", json={"on_battery": False, "runtime_s": 1800})
    assert res.json()["state"] == "ok"
    assert client.patch(f"/api/ups/{uid}", json={"source": "x"}).status_code == 422
    assert add(name="e").json()["state"] == "unknown"
    assert [u["node_label"] for u in client.get("/api/ups", params={"node_id": nid}).json()] == [
        "nas",
        "nas",
    ]
    url = f"/api/nodes/{nid}/ups/observations"
    body = {"source": "nut", "items": [{"name": "rack", "load_pct": 90}]}
    assert client.post(url, json=body).json()["created"] == 1
    rows = {u["name"]: u for u in client.get("/api/ups").json()}
    assert rows["rack"]["state"] == "warn" and rows["rack"]["observed_at"]
    assert client.delete(f"/api/ups/{uid}").status_code == 204


def test_updates_crud_and_summary(client: TestClient) -> None:
    cid = canvas(client)
    n1, n2 = node(client, cid, "nas"), node(client, cid, "pve")
    node(client, cid, "idle")

    def add(nid, pkg, **kw):
        return client.post(
            "/api/updates", json={"node_id": nid, "package": pkg, "manager": "apt"} | kw
        )

    assert add(n1, "openssl", security=True).status_code == 201
    assert add(n1, "curl").status_code == 201
    assert add(n1, "curl").status_code == 409
    assert add(n2, "curl").status_code == 201
    assert len(client.get("/api/updates", params={"security": "true"}).json()) == 1
    assert len(client.get("/api/updates", params={"canvas_id": cid}).json()) == 3
    summary = client.get("/api/updates/summary", params={"canvas_id": cid}).json()
    assert summary == [
        {"node_id": n1, "node_label": "nas", "total": 2, "security_count": 1, "state": "security"},
        {"node_id": n2, "node_label": "pve", "total": 1, "security_count": 0, "state": "pending"},
    ]
    uid = client.get("/api/updates", params={"node_id": n2}).json()[0]["id"]
    res = client.patch(f"/api/updates/{uid}", json={"security": True})
    assert res.json()["security"] is True
    assert client.patch(f"/api/updates/{uid}", json={"source": "x"}).status_code == 422
    assert client.delete(f"/api/updates/{uid}").status_code == 204


def test_updates_ingest_full_list(client: TestClient) -> None:
    nid = node(client, canvas(client), "nas")
    client.post("/api/updates", json={"node_id": nid, "package": "manual-pkg", "manager": "apt"})
    url = f"/api/nodes/{nid}/updates/observations"

    def pkg(name: str, new: str) -> dict:
        return {"package": name, "manager": "apt", "current_version": "1", "new_version": new}

    first = [pkg("a", "2"), pkg("b", "2"), pkg("c", "2")]
    res = client.post(url, json={"source": "apt", "items": first})
    assert res.json() == {"created": 3, "updated": 0, "removed": 0}
    second = [pkg("a", "3"), pkg("b", "2")]
    res = client.post(url, json={"source": "apt", "items": second})
    assert res.json() == {"created": 0, "updated": 2, "removed": 1}
    rows = {r["package"]: r for r in client.get("/api/updates").json()}
    assert set(rows) == {"manual-pkg", "a", "b"}
    assert rows["a"]["new_version"] == "3" and rows["a"]["observed_at"]
    assert rows["manual-pkg"]["source"] == "manual"
    assert client.post(url, json={"source": "manual", "items": []}).status_code == 422
    too_many = {"source": "apt", "items": [pkg(f"p{i}", "1") for i in range(501)]}
    assert client.post(url, json=too_many).status_code == 422


def test_cascade_on_node_delete(client: TestClient) -> None:
    nid = node(client, canvas(client), "nas")
    backup(client, nid, "x", "success", 1)
    assert client.delete(f"/api/nodes/{nid}").status_code == 204
    assert client.get("/api/backups").json() == []
