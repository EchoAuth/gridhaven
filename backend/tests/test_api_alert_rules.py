import yaml
from fastapi.testclient import TestClient

SECRET = "https://hooks.example/very-secret-token"


def build(client: TestClient) -> dict:
    cid = client.post("/api/canvases", json={"name": "Lab"}).json()["id"]
    zone = client.post(f"/api/canvases/{cid}/zones", json={"name": "dmz"}).json()["id"]
    out: dict = {"canvas": cid, "zone": zone, "checks": {}}
    for label, extra in (
        ("a", {"zone_id": zone}),
        ("b", {"meta": {"tags": ["Prod"]}}),
        ("c", {}),
    ):
        node = client.post(
            f"/api/canvases/{cid}/nodes", json={"type": "server", "label": label} | extra
        )
        assert node.status_code == 201, node.text
        check = client.post(
            f"/api/nodes/{node.json()['id']}/checks",
            json={"kind": "tcp", "target": label, "port": 1},
        )
        assert check.status_code == 201, check.text
        out["checks"][label] = check.json()["id"]
    return out


def enabled(client: TestClient, ids: dict) -> dict[str, bool]:
    return {k: client.get(f"/api/checks/{v}").json()["alert_enabled"] for k, v in ids.items()}


def test_bulk_switch_by_ids_zone_and_tag(client: TestClient) -> None:
    w = build(client)
    ids = w["checks"]
    res = client.post("/api/checks/alert-switch", json={"enabled": True, "check_ids": [ids["c"]]})
    assert res.json() == {"updated": 1, "check_ids": [ids["c"]]}
    assert enabled(client, ids) == {"a": False, "b": False, "c": True}
    res = client.post("/api/checks/alert-switch", json={"enabled": True, "zone_id": w["zone"]})
    assert res.json()["check_ids"] == [ids["a"]]
    assert enabled(client, ids) == {"a": True, "b": False, "c": True}
    res = client.post(
        "/api/checks/alert-switch",
        json={"enabled": True, "tag": "PROD", "canvas_id": w["canvas"]},
    )
    assert res.json()["check_ids"] == [ids["b"]]
    res = client.post("/api/checks/alert-switch", json={"enabled": False, "tag": "prod"})
    assert res.json()["updated"] == 1
    assert enabled(client, ids) == {"a": True, "b": False, "c": True}
    # canvas narrowing excludes other canvases
    other = client.post("/api/canvases", json={"name": "Other"}).json()["id"]
    res = client.post(
        "/api/checks/alert-switch",
        json={"enabled": False, "zone_id": w["zone"], "canvas_id": other},
    )
    assert res.json() == {"updated": 0, "check_ids": []}


def test_bulk_switch_validation(client: TestClient) -> None:
    w = build(client)
    url = "/api/checks/alert-switch"
    assert client.post(url, json={"enabled": True}).status_code == 422
    two = {"enabled": True, "zone_id": w["zone"], "tag": "x"}
    assert client.post(url, json=two).status_code == 422
    assert client.post(url, json={"enabled": True, "check_ids": [9999]}).status_code == 422
    assert client.post(url, json={"enabled": True, "zone_id": 9999}).status_code == 422


def test_rule_crud_and_validation(client: TestClient) -> None:
    w = build(client)
    target = client.post(
        "/api/alert-targets", json={"name": "ops", "kind": "webhook", "secret": {"url": SECRET}}
    ).json()["id"]
    url = "/api/alert-rules"
    assert client.get(url).json() == []
    made = client.post(
        url, json={"name": "t", "scope": "tag", "tag": " Prod ", "target_ids": [target]}
    )
    assert made.status_code == 201, made.text
    rule = made.json()
    assert rule["tag"] == "prod" and rule["target_ids"] == [target] and rule["enabled"]
    bad = [
        {"name": "x", "scope": "zone"},
        {"name": "x", "scope": "zone", "zone_id": 9999},
        {"name": "x", "scope": "tag"},
        {"name": "x", "scope": "tag", "tag": "  "},
        {"name": "x", "scope": "service"},
        {"name": "x", "scope": "service", "check_id": 9999},
        {"name": "x", "scope": "everything", "tag": "a"},
        {"name": "x", "scope": "everything", "zone_id": w["zone"]},
        {"name": "x", "scope": "everything", "check_id": w["checks"]["a"]},
        {"name": "x", "scope": "everything", "target_ids": [9999]},
    ]
    for body in bad:
        assert client.post(url, json=body).status_code == 422, body
    assert client.post(url, json={"name": "t", "scope": "everything"}).status_code == 409
    ok = client.post(url, json={"name": "all", "scope": "everything"}).json()
    # update: switching scope needs its field
    patch = f"{url}/{ok['id']}"
    assert client.patch(patch, json={"scope": "zone"}).status_code == 422
    res = client.patch(patch, json={"scope": "zone", "zone_id": w["zone"], "enabled": False})
    assert res.status_code == 200 and res.json()["enabled"] is False
    assert client.patch(patch, json={"name": "t"}).status_code == 409
    assert client.patch(patch, json={"target_ids": [9999]}).status_code == 422
    assert client.patch(patch, json={"target_ids": None}).json()["target_ids"] is None
    assert client.patch(f"{url}/9999", json={"enabled": True}).status_code == 404
    assert client.delete(patch).status_code == 204
    assert client.delete(patch).status_code == 404
    assert [r["name"] for r in client.get(url).json()] == ["t"]


def test_master_switch(client: TestClient) -> None:
    assert client.get("/api/alerts/master").json() == {"enabled": True, "source": "env"}
    assert client.get("/api/alerts/summary").json()["master_enabled"] is True
    res = client.put("/api/alerts/master", json={"enabled": False})
    assert res.json() == {"enabled": False, "source": "setting"}
    assert client.get("/api/alerts/master").json() == {"enabled": False, "source": "setting"}
    assert client.get("/api/alerts/summary").json()["master_enabled"] is False
    assert client.put("/api/alerts/master", json={"enabled": True}).json()["enabled"] is True


def test_export_yaml_has_no_secret(client: TestClient) -> None:
    w = build(client)
    target = client.post(
        "/api/alert-targets", json={"name": "ops", "kind": "webhook", "secret": {"url": SECRET}}
    ).json()["id"]
    client.post(
        "/api/alert-rules",
        json={"name": "dmz", "scope": "zone", "zone_id": w["zone"], "target_ids": [target]},
    )
    client.post("/api/checks/alert-switch", json={"enabled": True, "check_ids": [w["checks"]["a"]]})
    res = client.get("/api/alerts/export.yaml")
    assert res.status_code == 200 and res.headers["content-type"].startswith("text/yaml")
    assert "very-secret-token" not in res.text and "secret" not in res.text
    doc = yaml.safe_load(res.text)
    assert doc["targets"] == [{"name": "ops", "kind": "webhook", "enabled": True, "config": {}}]
    assert doc["rules"][0]["zone"] == "dmz" and doc["rules"][0]["targets"] == ["ops"]
    assert [c["label"] for c in doc["checks"]] == ["tcp a:1"]
    assert doc["master_enabled"] is True
