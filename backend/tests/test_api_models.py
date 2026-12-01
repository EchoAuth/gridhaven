from fastapi.testclient import TestClient


def canvas(client: TestClient) -> int:
    return client.post("/api/canvases", json={"name": "Lab"}).json()["id"]


def node(client: TestClient, cid: int, label: str, type_: str = "vm", **kw) -> dict:
    res = client.post(f"/api/canvases/{cid}/nodes", json={"type": type_, "label": label, **kw})
    assert res.status_code == 201, res.text
    return res.json()


def body(slug: str = "my-switch", **over) -> dict:
    data = {
        "slug": slug,
        "vendor": "Acme",
        "name": "Box",
        "kind": "switch",
        "height_u": 1,
        "groups": [{"id": "lan", "type": "rj45", "count": 4, "poe": "1-2"}],
    }
    data.update(over)
    return data


def test_requires_auth(anon_client: TestClient) -> None:
    assert anon_client.get("/api/models").status_code == 401


def test_list_filters_and_order(client: TestClient) -> None:
    items = client.get("/api/models").json()
    assert len(items) >= 15 and all(i["builtin"] for i in items)
    keys = [(i["vendor"].lower(), i["name"].lower()) for i in items]
    assert keys == sorted(keys)
    assert {i["kind"] for i in client.get("/api/models?kind=nas").json()} == {"nas"}
    hits = client.get("/api/models?q=TL-SG").json()
    assert hits and all("tl-sg" in (i["slug"] + i["name"]).lower() for i in hits)
    assert client.get("/api/models?q=nothing-matches-this").json() == []
    assert client.get("/api/models?q=ubiquiti").json()


def test_get_expanded(client: TestClient) -> None:
    res = client.get("/api/models/ubiquiti-usw-lite-8-poe")
    assert res.status_code == 200
    data = res.json()
    assert data["port_count"] == 8 and len(data["ports"]) == 8 and data["builtin"] is True
    assert [p["poe"] for p in data["ports"]] == [False] * 4 + [True] * 4
    assert client.get("/api/models/nope-nope").status_code == 404


def test_create_update_delete(client: TestClient) -> None:
    res = client.post("/api/models", json=body())
    assert res.status_code == 201 and res.json()["builtin"] is False
    assert client.post("/api/models", json=body()).status_code == 409
    assert client.post("/api/models", json=body("tplink-tl-sg108e")).status_code == 409
    assert client.post("/api/models", json=body("Bad Slug")).status_code == 422
    assert client.get("/api/models/my-switch").json()["ports"][0]["poe"] is True

    res = client.put("/api/models/my-switch", json=body(name="Renamed"))
    assert res.status_code == 200 and res.json()["name"] == "Renamed"
    assert client.put("/api/models/my-switch", json=body("other-slug")).status_code == 422
    assert client.put("/api/models/nope-nope", json=body("nope-nope")).status_code == 404

    assert client.delete("/api/models/my-switch").status_code == 204
    assert client.get("/api/models/my-switch").status_code == 404


def test_builtin_is_read_only(client: TestClient) -> None:
    slug = "tplink-tl-sg108e"
    assert client.put(f"/api/models/{slug}", json=body(slug)).status_code == 403
    assert client.delete(f"/api/models/{slug}").status_code == 403


def test_delete_in_use(client: TestClient) -> None:
    client.post("/api/models", json=body())
    cid = canvas(client)
    node(client, cid, "a", model_slug="my-switch")
    node(client, cid, "b", model_slug="my-switch")
    res = client.delete("/api/models/my-switch")
    assert res.status_code == 409 and "2" in res.json()["detail"]


def test_clone(client: TestClient) -> None:
    res = client.post(
        "/api/models/tplink-tl-sg2428p/clone", json={"slug": "my-sg2428p", "name": "My copy"}
    )
    assert res.status_code == 201
    data = res.json()
    assert data["builtin"] is False and data["name"] == "My copy" and data["port_count"] == 28
    assert (
        client.post(
            "/api/models/tplink-tl-sg2428p/clone", json={"slug": "my-sg2428p", "name": "x"}
        ).status_code
        == 409
    )
    assert (
        client.post(
            "/api/models/missing-one/clone", json={"slug": "abc-def", "name": "x"}
        ).status_code
        == 404
    )
    assert (
        client.post("/api/models/my-sg2428p/clone", json={"slug": "BAD", "name": "x"}).status_code
        == 422
    )


def test_node_model_slug(client: TestClient) -> None:
    cid = canvas(client)
    n = node(client, cid, "sw", type_="switch", model_slug="netgear-gs308")
    assert n["model_slug"] == "netgear-gs308"
    assert node(client, cid, "plain")["model_slug"] is None

    res = client.patch(f"/api/nodes/{n['id']}", json={"model_slug": "tplink-tl-sg108e"})
    assert res.json()["model_slug"] == "tplink-tl-sg108e"
    client.post("/api/models", json=body())
    assert (
        client.patch(f"/api/nodes/{n['id']}", json={"model_slug": "my-switch"}).status_code == 200
    )
    assert (
        client.patch(f"/api/nodes/{n['id']}", json={"model_slug": "ghost-model"}).status_code == 422
    )
    assert (
        client.patch(f"/api/nodes/{n['id']}", json={"model_slug": None}).json()["model_slug"]
        is None
    )
    res = client.post(
        f"/api/canvases/{cid}/nodes", json={"type": "vm", "label": "x", "model_slug": "ghost-model"}
    )
    assert res.status_code == 422
