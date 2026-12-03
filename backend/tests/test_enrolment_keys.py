from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from gridhaven.api import agent as agent_api
from gridhaven.db import SessionLocal, get_engine
from gridhaven.models import Agent, EnrolmentKey, Node

M1 = "a" * 64
M2 = "b" * 64


@pytest.fixture(autouse=True)
def _reset_limits():
    agent_api.reset_rate_limits()
    yield
    agent_api.reset_rate_limits()


def auth(secret: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {secret}"}


def make_key(client: TestClient, **body) -> dict:
    res = client.post("/api/enrolment-keys", json={"name": "fleet", **body})
    assert res.status_code == 201, res.text
    return res.json()


def body(uid: str = "host-0001-abcd", machine: str = M1, **extra) -> dict:
    return {
        "agent_uid": uid,
        "machine_id": machine,
        "hostname": "vps",
        "os": "Debian 12",
        "kernel": "6.1.0",
        "version": "0.1.0",
        "interval_s": 30,
        **extra,
    }


def report(uid: str) -> dict:
    return {
        "agent_uid": uid,
        "sent_at": "2030-01-01T00:00:00Z",
        "version": "0.1.0",
        "uptime_s": 1,
        "cpu_pct": 1.0,
        "load1": 0.1,
        "mem_pct": 1.0,
        "swap_pct": 0.0,
        "disks": [],
        "net_rx_bps": 0.0,
        "net_tx_bps": 0.0,
    }


def enrol(client: TestClient, key: str, **kw):
    return client.post("/api/agent/enroll-key", json=body(**kw), headers=auth(key))


@pytest.fixture
def canvas(client: TestClient) -> int:
    return client.post("/api/canvases", json={"name": "Lab"}).json()["id"]


def test_create_shows_secret_once(client: TestClient) -> None:
    created = make_key(client)
    secret = created["key"]
    assert secret.startswith("ghk_") and created["usable"] is True
    listing = client.get("/api/enrolment-keys")
    assert secret not in listing.text and "key" not in listing.json()[0]
    with SessionLocal(bind=get_engine()) as s:
        row = s.scalars(select(EnrolmentKey)).one()
        assert row.key_hash != secret and len(row.key_hash) == 64


def test_create_validation(client: TestClient) -> None:
    assert client.post("/api/enrolment-keys", json={"name": "x", "canvas_id": 9}).status_code == 422
    past = (datetime.now(UTC) - timedelta(hours=1)).isoformat()
    assert (
        client.post("/api/enrolment-keys", json={"name": "x", "expires_at": past}).status_code
        == 422
    )
    assert client.post("/api/enrolment-keys", json={"name": "x", "max_uses": 0}).status_code == 422


def test_three_hosts_one_key(client: TestClient, canvas: int) -> None:
    key = make_key(client)["key"]
    results = [enrol(client, key, uid=f"host-000{i}-abcd", machine=f"{i}" * 64) for i in range(3)]
    assert all(r.status_code == 201 for r in results), [r.text for r in results]
    data = [r.json() for r in results]
    assert len({d["agent_id"] for d in data}) == 3
    assert len({d["token"] for d in data}) == 3 and len({d["node_id"] for d in data}) == 3
    assert all(d["token"].startswith("gha_") and d["cloned"] is False for d in data)
    anon = TestClient(client.app)
    for d in data:
        r = anon.post("/api/agent/report", json=report(d["agent_uid"]), headers=auth(d["token"]))
        assert r.status_code == 202
    tokens = {t["agent"]["id"]: t["id"] for t in client.get("/api/agent-tokens").json()}
    assert client.delete(f"/api/agent-tokens/{tokens[data[0]['agent_id']]}").status_code == 204
    codes = [
        anon.post(
            "/api/agent/report", json=report(d["agent_uid"]), headers=auth(d["token"])
        ).status_code
        for d in data
    ]
    assert codes == [401, 202, 202]


def test_key_limits_and_kinds(client: TestClient, canvas: int) -> None:
    anon_client = TestClient(client.app)
    key = make_key(client, max_uses=2)["key"]
    assert enrol(client, key, uid="host-0001-aaaa", machine="1" * 64).status_code == 201
    assert enrol(client, key, uid="host-0002-aaaa", machine="2" * 64).status_code == 201
    third = enrol(client, key, uid="host-0003-aaaa", machine="3" * 64)
    assert third.status_code == 403 and third.json()["detail"] == "Enrolment key used up"
    assert client.get("/api/enrolment-keys").json()[0]["usable"] is False

    expiring = make_key(client, expires_at=(datetime.now(UTC) + timedelta(hours=1)).isoformat())
    with SessionLocal(bind=get_engine()) as s:
        row = s.get(EnrolmentKey, expiring["id"])
        row.expires_at = datetime.now(UTC) - timedelta(minutes=1)
        s.commit()
    r = enrol(client, expiring["key"], uid="host-0004-aaaa", machine="4" * 64)
    assert r.status_code == 403 and r.json()["detail"] == "Enrolment key expired"

    revoked = make_key(client)
    assert client.delete(f"/api/enrolment-keys/{revoked['id']}").status_code == 204
    assert enrol(client, revoked["key"]).status_code == 401
    assert client.delete(f"/api/enrolment-keys/{revoked['id']}").status_code == 404

    assert (
        anon_client.post("/api/agent/report", json=report("x" * 8), headers=auth(key)).status_code
        == 401
    )
    assert anon_client.get("/api/canvases", headers=auth(key)).status_code == 401
    token = client.post("/api/agent-tokens", json={"name": "t"}).json()["token"]
    assert enrol(anon_client, token).status_code == 401
    assert anon_client.post("/api/agent/enroll-key", json=body()).status_code == 401


def test_reinstall_keeps_node(client: TestClient, canvas: int) -> None:
    created = make_key(client, max_uses=1)
    first = enrol(client, created["key"]).json()
    again = enrol(client, created["key"])
    assert again.status_code == 201, again.text
    second = again.json()
    assert second["node_id"] == first["node_id"] and second["agent_id"] == first["agent_id"]
    assert second["agent_uid"] == first["agent_uid"] and second["cloned"] is False
    anon = TestClient(client.app)
    uid = first["agent_uid"]
    assert (
        anon.post("/api/agent/report", json=report(uid), headers=auth(first["token"])).status_code
        == 401
    )
    assert (
        anon.post("/api/agent/report", json=report(uid), headers=auth(second["token"])).status_code
        == 202
    )
    assert client.get("/api/enrolment-keys").json()[0]["uses"] == 1


def test_clone_gets_new_identity(client: TestClient, canvas: int) -> None:
    key = make_key(client)["key"]
    first = enrol(client, key).json()
    clone = enrol(client, key, machine=M2).json()
    assert clone["cloned"] is True
    assert clone["agent_uid"] != first["agent_uid"]
    assert clone["node_id"] != first["node_id"] and clone["agent_id"] != first["agent_id"]
    anon = TestClient(client.app)
    ok = anon.post(
        "/api/agent/report", json=report(first["agent_uid"]), headers=auth(first["token"])
    )
    assert ok.status_code == 202
    with SessionLocal(bind=get_engine()) as s:
        assert s.get(Agent, first["agent_id"]).machine_id == M1


def test_unique_names_and_rename(client: TestClient, canvas: int) -> None:
    key = make_key(client)["key"]
    a = enrol(client, key, uid="host-0001-aaaa", machine="1" * 64).json()
    b = enrol(client, key, uid="host-0002-aaaa", machine="2" * 64).json()
    labels = {n["id"]: n["label"] for n in client.get(f"/api/canvases/{canvas}/nodes").json()}
    assert labels[a["node_id"]] == "vps" and labels[b["node_id"]] == "vps-2"
    assert client.patch(f"/api/agents/{b['agent_id']}", json={"name": "vps"}).status_code == 409
    res = client.patch(f"/api/agents/{b['agent_id']}", json={"name": "db-1"})
    assert res.status_code == 200 and res.json()["name"] == "db-1"
    with SessionLocal(bind=get_engine()) as s:
        assert s.get(Node, b["node_id"]).label == "db-1"
    assert client.patch(f"/api/agents/{b['agent_id']}", json={"name": "db-1"}).status_code == 200
    assert client.patch("/api/agents/999", json={"name": "z"}).status_code == 404


def test_rotate(client: TestClient, canvas: int) -> None:
    key = make_key(client)["key"]
    first = enrol(client, key).json()
    tokens = client.get("/api/agent-tokens").json()
    old_id = tokens[0]["id"]
    assert tokens[0]["agent"]["machine_id"] == M1[:12]
    res = client.post(f"/api/agent-tokens/{old_id}/rotate")
    assert res.status_code == 200, res.text
    new = res.json()
    assert new["token"].startswith("gha_") and new["id"] != old_id
    anon = TestClient(client.app)
    uid = first["agent_uid"]
    assert (
        anon.post("/api/agent/report", json=report(uid), headers=auth(first["token"])).status_code
        == 401
    )
    assert (
        anon.post("/api/agent/report", json=report(uid), headers=auth(new["token"])).status_code
        == 202
    )
    assert client.post(f"/api/agent-tokens/{old_id}/rotate").status_code == 404
    assert client.post("/api/agent-tokens/999/rotate").status_code == 404
    listed = client.get("/api/agent-tokens").json()
    assert len(listed) == 1 and listed[0]["agent"]["id"] == first["agent_id"]


def test_tags_merge(client: TestClient, canvas: int) -> None:
    key = make_key(client, tags=["prod", "edge"])["key"]
    res = enrol(client, key, tags=["edge", "db", " "]).json()
    assert client.get("/api/agent-tokens").json()[0]["tags"] == ["prod", "edge", "db"]
    with SessionLocal(bind=get_engine()) as s:
        assert s.get(Node, res["node_id"]).meta_json["tags"] == ["prod", "edge", "db"]
