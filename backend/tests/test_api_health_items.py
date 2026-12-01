from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event

from gridhaven.api import health_items
from gridhaven.db import get_engine

NOW = datetime(2026, 6, 1, 12, 0, tzinfo=UTC)


@pytest.fixture(autouse=True)
def frozen(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(health_items, "_now", lambda: NOW)


def canvas(client: TestClient, name: str = "Lab") -> int:
    return client.post("/api/canvases", json={"name": name}).json()["id"]


def node(client: TestClient, cid: int, label: str) -> int:
    body = {"type": "server", "label": label}
    return client.post(f"/api/canvases/{cid}/nodes", json=body).json()["id"]


def add(client: TestClient, nid: int, kind: str, name: str, data: dict, **kw):
    return client.post(
        "/api/health-items", json={"node_id": nid, "kind": kind, "name": name, "data": data} | kw
    )


def psu(status: str) -> dict:
    return {"status": status}


def cert_in(days: float) -> dict:
    return {"expires_at": (NOW + timedelta(days=days)).isoformat()}


def test_requires_session(anon_client: TestClient) -> None:
    assert anon_client.get("/api/health-items").status_code == 401
    assert anon_client.get("/api/health-items/summary").status_code == 401
    assert anon_client.post("/api/nodes/1/health/observations", json={}).status_code == 401


def test_liveness_route_untouched(client: TestClient) -> None:
    assert client.get("/api/health").json()["status"] == "ok"


def test_crud(client: TestClient) -> None:
    nid = node(client, canvas(client), "pve")
    res = add(client, nid, "pool", "tank", {"used_pct": 84, "status": "online"})
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["source"] == "manual"
    assert (body["state"], body["detail"]) == ("warn", "pool 84% used")
    assert body["observed_at"] is None and body["updated_at"]
    iid = body["id"]

    res = client.patch(f"/api/health-items/{iid}", json={"name": "rpool", "warn_override": 90})
    assert res.status_code == 200
    assert res.json()["name"] == "rpool" and res.json()["state"] == "ok"
    res = client.patch(
        f"/api/health-items/{iid}", json={"data": {"used_pct": 95, "status": "online"}}
    )
    assert res.json()["state"] == "degraded" or res.json()["state"] == "warn"
    res = client.patch(f"/api/health-items/{iid}", json={"warn_override": None})
    assert res.json()["state"] == "degraded"

    assert client.delete(f"/api/health-items/{iid}").status_code == 204
    assert client.delete(f"/api/health-items/{iid}").status_code == 404
    assert client.patch(f"/api/health-items/{iid}", json={"name": "x"}).status_code == 404
    assert client.get("/api/health-items").json() == []


def test_create_errors(client: TestClient) -> None:
    nid = node(client, canvas(client), "pve")
    assert add(client, 999, "psu", "PSU 1", psu("ok")).status_code == 404
    assert add(client, nid, "toaster", "x", {}).status_code == 422
    assert add(client, nid, "psu", "PSU 1", psu("exploded")).status_code == 422
    assert add(client, nid, "cert", "x", {"issuer": "a"}).status_code == 422
    assert add(client, nid, "psu", "", psu("ok")).status_code == 422
    assert add(client, nid, "psu", "PSU 1", psu("ok")).status_code == 201
    assert add(client, nid, "psu", "PSU 1", psu("failed")).status_code == 409
    other = add(client, nid, "psu", "PSU 2", psu("ok")).json()["id"]
    assert client.patch(f"/api/health-items/{other}", json={"name": "PSU 1"}).status_code == 409
    assert (
        client.patch(f"/api/health-items/{other}", json={"data": {"status": "x"}}).status_code
        == 422
    )
    assert client.patch(f"/api/health-items/{other}", json={"data": None}).status_code == 422


def test_source_forced_manual(client: TestClient) -> None:
    nid = node(client, canvas(client), "pve")
    res = add(client, nid, "psu", "PSU 1", psu("ok"), source="agent")
    assert res.json()["source"] == "manual"


def test_filters_and_problems(client: TestClient) -> None:
    c1, c2 = canvas(client, "A"), canvas(client, "B")
    n1, n2, n3 = node(client, c1, "a1"), node(client, c1, "a2"), node(client, c2, "b1")
    add(client, n1, "psu", "PSU 1", psu("ok"))
    add(client, n1, "psu", "PSU 2", psu("absent"))
    add(client, n2, "psu", "PSU 1", psu("failed"))
    add(client, n3, "cert", "x", cert_in(100))
    get = lambda q: client.get(f"/api/health-items?{q}").json()  # noqa: E731
    assert len(get("")) == 4
    assert len(get(f"canvas_id={c1}")) == 3
    assert len(get(f"node_id={n1}")) == 2
    assert [i["kind"] for i in get("kind=cert")] == ["cert"]
    assert {i["state"] for i in get("problems=1")} == {"warn", "degraded"}
    assert len(get(f"problems=1&canvas_id={c2}")) == 0
    assert client.get("/api/health-items?kind=nope").status_code == 422


def test_summary_order_counts_and_problems(client: TestClient) -> None:
    cid = canvas(client)
    zed, alpha, beta, empty = (node(client, cid, n) for n in ("zed", "alpha", "beta", "empty"))
    add(client, zed, "psu", "PSU 1", psu("ok"))
    add(client, alpha, "psu", "PSU 1", psu("ok"))
    add(client, alpha, "psu", "PSU 2", psu("absent"))
    add(client, beta, "psu", "PSU 1", psu("failed"))
    add(client, beta, "psu", "PSU 2", psu("ok"))
    add(client, beta, "psu", "PSU 3", psu("absent"))
    groups = client.get("/api/health-items/summary").json()
    assert [g["node_name"] for g in groups] == ["beta", "alpha", "zed"]
    assert empty not in [g["node_id"] for g in groups]
    beta_g = groups[0]
    assert beta_g["state"] == "degraded"
    assert beta_g["counts"] == {"ok": 1, "warn": 1, "degraded": 1, "unknown": 0}
    assert [i["state"] for i in beta_g["items"]] == ["degraded", "warn", "ok"]
    assert beta_g["canvas_name"] == "Lab" and beta_g["node_type"] == "server"
    assert groups[1]["state"] == "warn" and groups[2]["state"] == "ok"

    probs = client.get("/api/health-items/summary?problems=1").json()
    assert [g["node_name"] for g in probs] == ["beta", "alpha"]
    assert probs[0]["counts"] == {"ok": 0, "warn": 1, "degraded": 1, "unknown": 0}
    assert all(i["state"] in ("warn", "degraded") for g in probs for i in g["items"])
    other = canvas(client, "Other")
    assert client.get(f"/api/health-items/summary?canvas_id={other}").json() == []


def test_summary_query_count_is_fixed(client: TestClient) -> None:
    cid = canvas(client)
    nodes = [node(client, cid, f"n{i}") for i in range(30)]
    add(client, nodes[0], "psu", "PSU 1", psu("ok"))
    engine = get_engine()
    counter = {"n": 0}

    def count(*_a) -> None:
        counter["n"] += 1

    event.listen(engine, "before_cursor_execute", count)
    try:
        client.get("/api/health-items/summary")
        few = counter["n"]
        for nid in nodes[1:]:
            add(client, nid, "psu", "PSU 1", psu("failed"))
            add(client, nid, "cert", "c", cert_in(3))
        counter["n"] = 0
        client.get("/api/health-items/summary")
        many = counter["n"]
    finally:
        event.remove(engine, "before_cursor_execute", count)
    assert few == many


def test_cert_counts_down_at_read_time(client: TestClient, monkeypatch) -> None:
    nid = node(client, canvas(client), "pve")
    add(client, nid, "cert", "pve.lan", cert_in(40))
    item = lambda: client.get("/api/health-items").json()[0]  # noqa: E731
    assert (item()["state"], item()["detail"]) == ("ok", "expires in 40 days")
    monkeypatch.setattr(health_items, "_now", lambda: NOW + timedelta(days=15))
    assert (item()["state"], item()["detail"]) == ("warn", "expires in 25 days")
    monkeypatch.setattr(health_items, "_now", lambda: NOW + timedelta(days=36))
    assert item()["state"] == "degraded"
    monkeypatch.setattr(health_items, "_now", lambda: NOW + timedelta(days=41))
    assert (item()["state"], item()["detail"]) == ("degraded", "expired 1 day ago")


def obs(kind: str, name: str, data: dict, **kw) -> dict:
    return {"kind": kind, "name": name, "data": data} | kw


def test_ingest_upsert_and_counts(client: TestClient) -> None:
    nid = node(client, canvas(client), "nas")
    url = f"/api/nodes/{nid}/health/observations"
    batch = {
        "source": "agent",
        "items": [obs("psu", "PSU 1", psu("ok")), obs("disk", "/dev/sda", {"smart": "passed"})],
    }
    assert client.post(url, json=batch).json() == {"created": 2, "updated": 0}
    batch["items"][0] = obs("psu", "PSU 1", psu("failed"))
    batch["items"].append(obs("psu", "PSU 2", psu("ok")))
    assert client.post(url, json=batch).json() == {"created": 1, "updated": 2}
    items = {i["name"]: i for i in client.get("/api/health-items").json()}
    assert len(items) == 3 and items["PSU 1"]["state"] == "degraded"
    assert items["PSU 1"]["source"] == "agent" and items["PSU 1"]["observed_at"]
    # a manual item with the same identity is a different row
    assert add(client, nid, "psu", "PSU 1", psu("ok")).status_code == 201
    assert len(client.get("/api/health-items").json()) == 4


def test_ingest_rejections(client: TestClient) -> None:
    nid = node(client, canvas(client), "nas")
    url = f"/api/nodes/{nid}/health/observations"
    good = [obs("psu", "PSU 1", psu("ok"))]
    assert client.post(url, json={"source": "manual", "items": good}).status_code == 422
    assert client.post(url, json={"source": "Manual", "items": good}).status_code == 422
    assert client.post(url, json={"source": "", "items": good}).status_code == 422
    bad = [obs("psu", "PSU 1", psu("nope"))]
    assert client.post(url, json={"source": "agent", "items": bad}).status_code == 422
    big = [obs("psu", f"p{i}", psu("ok")) for i in range(501)]
    assert client.post(url, json={"source": "agent", "items": big}).status_code == 422
    ok500 = [obs("psu", f"p{i}", psu("ok")) for i in range(500)]
    assert client.post(url, json={"source": "agent", "items": ok500}).json()["created"] == 500
    assert (
        client.post("/api/nodes/999/health/observations", json={"source": "a", "items": good})
    ).status_code == 404


def test_ingest_stale_observation_reads_unknown(client: TestClient) -> None:
    nid = node(client, canvas(client), "nas")
    old = (NOW - timedelta(hours=30)).isoformat()
    body = {"source": "agent", "items": [obs("psu", "PSU 1", psu("ok"), observed_at=old)]}
    client.post(f"/api/nodes/{nid}/health/observations", json=body)
    item = client.get("/api/health-items").json()[0]
    assert (item["state"], item["detail"]) == ("unknown", "stale")


def test_node_delete_cascades(client: TestClient) -> None:
    nid = node(client, canvas(client), "nas")
    add(client, nid, "psu", "PSU 1", psu("ok"))
    assert client.delete(f"/api/nodes/{nid}").status_code == 204
    assert client.get("/api/health-items").json() == []
