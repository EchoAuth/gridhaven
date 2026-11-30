from fastapi.testclient import TestClient


def canvas(client: TestClient, name: str = "Lab") -> int:
    return client.post("/api/canvases", json={"name": name}).json()["id"]


def node(client: TestClient, cid: int, label: str = "n") -> int:
    res = client.post(f"/api/canvases/{cid}/nodes", json={"type": "switch", "label": label})
    return res.json()["id"]


def test_link_crud_round_trip(client: TestClient) -> None:
    cid = canvas(client)
    a, b, c = node(client, cid, "a"), node(client, cid, "b"), node(client, cid, "c")
    res = client.post(
        f"/api/canvases/{cid}/links",
        json={
            "source_id": a,
            "target_id": b,
            "kind": "vlan",
            "label": "trunk",
            "vlan_id": 20,
            "speed_mbps": 10000,
        },
    )
    assert res.status_code == 201
    link = res.json()
    assert link["canvas_id"] == cid and link["kind"] == "vlan" and link["speed_mbps"] == 10000
    lid = link["id"]
    assert client.get(f"/api/links/{lid}").json() == link
    assert client.get(f"/api/canvases/{cid}/links").json() == [link]

    res = client.patch(f"/api/links/{lid}", json={"target_id": c, "vlan_id": None, "label": "x"})
    assert res.status_code == 200
    assert res.json()["target_id"] == c and res.json()["vlan_id"] is None
    assert res.json()["source_id"] == a and res.json()["speed_mbps"] == 10000
    res = client.patch(f"/api/links/{lid}", json={"speed_mbps": None})
    assert res.json()["speed_mbps"] is None

    assert client.delete(f"/api/links/{lid}").status_code == 204
    assert client.get(f"/api/links/{lid}").status_code == 404
    assert client.patch(f"/api/links/{lid}", json={"label": "x"}).status_code == 404
    assert client.delete(f"/api/links/{lid}").status_code == 404
    assert client.get("/api/canvases/999/links").status_code == 404


def test_link_defaults(client: TestClient) -> None:
    cid = canvas(client)
    a, b = node(client, cid, "a"), node(client, cid, "b")
    link = client.post(f"/api/canvases/{cid}/links", json={"source_id": a, "target_id": b}).json()
    assert link["kind"] == "ethernet" and link["label"] == "" and link["vlan_id"] is None


def test_link_across_canvases_rejected(client: TestClient) -> None:
    c1, c2 = canvas(client, "A"), canvas(client, "B")
    a, b = node(client, c1, "a"), node(client, c2, "b")
    res = client.post(f"/api/canvases/{c1}/links", json={"source_id": a, "target_id": b})
    assert res.status_code == 422 and "detail" in res.json()
    res = client.post(f"/api/canvases/{c2}/links", json={"source_id": a, "target_id": b})
    assert res.status_code == 422
    assert (
        client.post(
            f"/api/canvases/{c1}/links", json={"source_id": a, "target_id": 999}
        ).status_code
        == 422
    )
    a2 = node(client, c1, "a2")
    lid = client.post(f"/api/canvases/{c1}/links", json={"source_id": a, "target_id": a2}).json()[
        "id"
    ]
    assert client.patch(f"/api/links/{lid}", json={"target_id": b}).status_code == 422
    assert client.get(f"/api/links/{lid}").json()["target_id"] == a2


def test_self_link_rejected(client: TestClient) -> None:
    cid = canvas(client)
    a, b = node(client, cid, "a"), node(client, cid, "b")
    res = client.post(f"/api/canvases/{cid}/links", json={"source_id": a, "target_id": a})
    assert res.status_code == 422
    lid = client.post(f"/api/canvases/{cid}/links", json={"source_id": a, "target_id": b}).json()[
        "id"
    ]
    assert client.patch(f"/api/links/{lid}", json={"target_id": a}).status_code == 422
    assert client.get(f"/api/links/{lid}").json()["target_id"] == b


def test_link_field_validation(client: TestClient) -> None:
    cid = canvas(client)
    a, b = node(client, cid, "a"), node(client, cid, "b")
    url = f"/api/canvases/{cid}/links"
    base = {"source_id": a, "target_id": b}
    for extra in (
        {"vlan_id": 0},
        {"vlan_id": 4095},
        {"speed_mbps": 0},
        {"speed_mbps": -1},
        {"kind": "carrier-pigeon"},
        {"label": "x" * 121},
    ):
        assert client.post(url, json={**base, **extra}).status_code == 422, extra
    assert client.post(url, json={**base, "vlan_id": 4094, "speed_mbps": 1}).status_code == 201
    assert client.post(url, json={"source_id": a}).status_code == 422
    lid = client.get(url).json()[0]["id"]
    assert client.patch(f"/api/links/{lid}", json={"kind": None}).status_code == 422
    assert client.patch(f"/api/links/{lid}", json={"source_id": None}).status_code == 422
