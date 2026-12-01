import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from gridhaven.alerts import senders
from gridhaven.config import get_settings
from gridhaven.db import SessionLocal, get_engine
from gridhaven.models import AlertMessage, AlertTarget

URL = "https://hooks.example/very-secret-token"


def node(client: TestClient) -> int:
    cid = client.post("/api/canvases", json={"name": "Lab"}).json()["id"]
    return client.post(
        f"/api/canvases/{cid}/nodes", json={"type": "server", "label": "pve"}
    ).json()["id"]


def hook(client: TestClient, name: str = "ops") -> dict:
    res = client.post(
        "/api/alert-targets",
        json={"name": name, "kind": "webhook", "secret": {"url": URL}},
    )
    assert res.status_code == 201, res.text
    return res.json()


def test_target_never_exposes_secret_and_stores_ciphertext(client: TestClient) -> None:
    created = hook(client)
    assert created["secret_set"] is True and "secret" not in created
    listing = client.get("/api/alert-targets")
    assert "very-secret-token" not in listing.text
    assert set(listing.json()[0]) == {
        "id",
        "name",
        "kind",
        "enabled",
        "config",
        "secret_set",
        "created_at",
    }
    with SessionLocal(bind=get_engine(get_settings().db_url)) as s:
        stored = s.scalars(select(AlertTarget)).one().secret
    assert stored and "very-secret-token" not in stored


def test_target_validation_and_crud(client: TestClient) -> None:
    bad = client.post(
        "/api/alert-targets", json={"name": "x", "kind": "webhook", "secret": {"url": "ftp://x"}}
    )
    assert bad.status_code == 422 and "ftp://x" not in bad.text
    assert (
        client.post("/api/alert-targets", json={"name": "x", "kind": "webhook"}).status_code == 422
    )
    log = client.post("/api/alert-targets", json={"name": "log", "kind": "log"})
    assert log.status_code == 201 and log.json()["secret_set"] is False
    assert client.post("/api/alert-targets", json={"name": "log", "kind": "log"}).status_code == 409
    tid = hook(client)["id"]
    patched = client.patch(f"/api/alert-targets/{tid}", json={"enabled": False})
    assert patched.json()["enabled"] is False and patched.json()["secret_set"] is True
    assert (
        client.patch(f"/api/alert-targets/{tid}", json={"secret": {"url": "nope"}}).status_code
        == 422
    )
    assert client.delete(f"/api/alert-targets/{tid}").status_code == 204
    assert client.delete(f"/api/alert-targets/{tid}").status_code == 404


def test_target_test_sends_and_records(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    status = {"code": 200}

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(status["code"])

    monkeypatch.setattr(senders, "HTTP_TRANSPORT", httpx.MockTransport(handler))
    tid = hook(client)["id"]
    ok = client.post(f"/api/alert-targets/{tid}/test")
    assert ok.json()["status"] == "sent"
    status["code"] = 500
    bad = client.post(f"/api/alert-targets/{tid}/test")
    assert bad.json()["status"] == "failed" and "very-secret-token" not in bad.text
    with SessionLocal(bind=get_engine(get_settings().db_url)) as s:
        rows = s.scalars(select(AlertMessage).order_by(AlertMessage.id)).all()
    assert [(m.kind.value, m.status.value, m.alert_id) for m in rows] == [
        ("test", "sent", None),
        ("test", "failed", None),
    ]


def test_check_alert_fields(client: TestClient) -> None:
    nid = node(client)
    tid = hook(client)["id"]
    res = client.post(
        f"/api/nodes/{nid}/checks",
        json={
            "kind": "icmp",
            "target": "10.0.0.1",
            "alert_enabled": True,
            "alert_threshold": 2,
            "alert_quiet_start": "22:00",
            "alert_quiet_end": "07:00",
            "alert_target_ids": [tid],
        },
    )
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["alert_enabled"] and body["alert_threshold"] == 2 and body["alert_recovery"]
    assert body["alert_cooldown_s"] == 900 and body["alert_target_ids"] == [tid]
    assert body["fail_count"] == 0
    cid = body["id"]
    for bad in (
        {"alert_threshold": 0},
        {"alert_threshold": 21},
        {"alert_cooldown_s": 86401},
        {"alert_quiet_start": "25:00"},
        {"alert_quiet_start": None},
        {"alert_target_ids": [999]},
    ):
        assert client.patch(f"/api/checks/{cid}", json=bad).status_code == 422, bad
    ok = client.patch(
        f"/api/checks/{cid}",
        json={"alert_quiet_start": None, "alert_quiet_end": None, "alert_target_ids": None},
    )
    assert ok.status_code == 200 and ok.json()["alert_quiet_start"] is None
    one_sided = client.post(
        f"/api/nodes/{nid}/checks",
        json={"kind": "icmp", "target": "x", "alert_quiet_start": "01:00"},
    )
    assert one_sided.status_code == 422
    assert (
        client.post(
            f"/api/nodes/{nid}/checks",
            json={"kind": "icmp", "target": "x", "alert_target_ids": [5]},
        ).status_code
        == 422
    )
    rows = client.get("/api/services").json()
    assert {r["check_id"]: r["alert_enabled"] for r in rows} == {cid: True}


def test_alert_listing_detail_summary(client: TestClient) -> None:
    from datetime import UTC, datetime

    from gridhaven.alerts.engine import on_result
    from gridhaven.models import Check, CheckState, Node

    nid = node(client)
    tid = hook(client)["id"]
    cid = client.post(
        f"/api/nodes/{nid}/checks",
        json={
            "kind": "tcp",
            "port": 22,
            "target": "pve",
            "alert_enabled": True,
            "alert_threshold": 1,
        },
    ).json()["id"]
    child_node = client.post(
        f"/api/canvases/{client.get('/api/canvases').json()[0]['id']}/nodes",
        json={"type": "vm", "label": "vm1", "parent_id": nid},
    ).json()["id"]
    child_check = client.post(
        f"/api/nodes/{child_node}/checks",
        json={"kind": "icmp", "target": "vm1", "alert_enabled": True, "alert_threshold": 1},
    ).json()["id"]
    t = datetime(2030, 1, 1, tzinfo=UTC)
    with SessionLocal(bind=get_engine(get_settings().db_url)) as s:
        on_result(s, s.get(Check, cid), CheckState.down, t)
        on_result(s, s.get(Check, child_check), CheckState.down, t)
        assert s.get(Node, nid) is not None

    summary = client.get("/api/alerts/summary").json()
    assert summary == {
        "services_with_alerts": 2,
        "services_total": 2,
        "open": 2,
        "targets_enabled": 1,
        "master_enabled": True,
    }
    rows = client.get("/api/alerts").json()
    assert [r["node_label"] for r in rows] == ["pve", "vm1"]
    root, child = rows
    assert root["folded_count"] == 1 and root["root_alert_id"] is None
    assert root["check_label"] == "tcp pve:22" and root["message_status"] == "pending"
    assert child["root_alert_id"] == root["id"] and child["message_status"] is None
    assert client.get("/api/alerts?state=resolved").json() == []
    assert len(client.get("/api/alerts?state=all").json()) == 2
    assert client.get("/api/alerts?state=bogus").status_code == 422
    detail = client.get(f"/api/alerts/{root['id']}").json()
    assert [c["node_label"] for c in detail["children"]] == ["vm1"]
    (message,) = detail["messages"]
    assert message["target_name"] == "ops" and message["status"] == "pending"
    assert set(message) == {
        "id",
        "target_name",
        "kind",
        "status",
        "attempts",
        "last_error",
        "sent_at",
    }
    assert tid and client.get("/api/alerts/9999").status_code == 404


def test_alerts_require_login(anon_client: TestClient) -> None:
    assert anon_client.get("/api/alerts").status_code == 401
    assert anon_client.get("/api/alert-targets").status_code == 401
