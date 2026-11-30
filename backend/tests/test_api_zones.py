from fastapi.testclient import TestClient


def canvas(client: TestClient, name: str = "Lab") -> int:
    return client.post("/api/canvases", json={"name": name}).json()["id"]


def test_zone_crud_round_trip(client: TestClient) -> None:
    cid = canvas(client)
    res = client.post(
        f"/api/canvases/{cid}/zones",
        json={"name": "Servers", "kind": "vlan", "vlan_id": 20, "color": "blue", "x": 1, "y": 2},
    )
    assert res.status_code == 201
    zone = res.json()
    assert zone["canvas_id"] == cid and zone["vlan_id"] == 20 and zone["width"] == 400
    zid = zone["id"]

    assert client.get(f"/api/zones/{zid}").json() == zone
    assert client.get(f"/api/canvases/{cid}/zones").json() == [zone]

    res = client.patch(f"/api/zones/{zid}", json={"name": "Srv", "width": 800})
    assert res.status_code == 200
    assert res.json()["name"] == "Srv" and res.json()["width"] == 800
    assert res.json()["vlan_id"] == 20 and res.json()["color"] == "blue"

    assert client.delete(f"/api/zones/{zid}").status_code == 204
    assert client.get(f"/api/zones/{zid}").status_code == 404
    assert client.delete(f"/api/zones/{zid}").status_code == 404
    assert client.get("/api/canvases/999/zones").status_code == 404
    assert client.post("/api/canvases/999/zones", json={"name": "z"}).status_code == 404


def test_zone_vlan_rules(client: TestClient) -> None:
    cid = canvas(client)
    url = f"/api/canvases/{cid}/zones"
    assert client.post(url, json={"name": "v", "kind": "vlan"}).status_code == 422
    for bad in (4095, 0, -1):
        body = {"name": "v", "kind": "vlan", "vlan_id": bad}
        assert client.post(url, json=body).status_code == 422
    assert client.post(url, json={"name": "v", "kind": "vlan", "vlan_id": 4094}).status_code == 201
    assert client.post(url, json={"name": "p", "kind": "zone", "vlan_id": 5}).status_code == 422
    assert client.post(url, json={"name": "p", "kind": "bogus"}).status_code == 422


def test_zone_field_validation(client: TestClient) -> None:
    cid = canvas(client)
    url = f"/api/canvases/{cid}/zones"
    assert client.post(url, json={"name": ""}).status_code == 422
    assert client.post(url, json={"name": "x" * 81}).status_code == 422
    assert client.post(url, json={"name": "z", "width": 0}).status_code == 422
    assert client.post(url, json={"name": "z", "height": -5}).status_code == 422


def test_zone_patch_vlan_rules(client: TestClient) -> None:
    cid = canvas(client)
    plain = client.post(f"/api/canvases/{cid}/zones", json={"name": "p"}).json()
    # becoming a vlan needs an id
    assert client.patch(f"/api/zones/{plain['id']}", json={"kind": "vlan"}).status_code == 422
    res = client.patch(f"/api/zones/{plain['id']}", json={"kind": "vlan", "vlan_id": 7})
    assert res.status_code == 200 and res.json()["vlan_id"] == 7
    assert client.patch(f"/api/zones/{plain['id']}", json={"vlan_id": 4095}).status_code == 422
    assert client.patch(f"/api/zones/{plain['id']}", json={"vlan_id": None}).status_code == 422
    # leaving vlan clears the id
    res = client.patch(f"/api/zones/{plain['id']}", json={"kind": "zone"})
    assert res.status_code == 200 and res.json()["vlan_id"] is None
    assert client.patch(f"/api/zones/{plain['id']}", json={"width": 0}).status_code == 422
    assert client.patch(f"/api/zones/{plain['id']}", json={"name": None}).status_code == 422


def test_delete_zone_nulls_node_zone(client: TestClient) -> None:
    cid = canvas(client)
    z = client.post(f"/api/canvases/{cid}/zones", json={"name": "z"}).json()
    n = client.post(
        f"/api/canvases/{cid}/nodes", json={"type": "vm", "label": "a", "zone_id": z["id"]}
    ).json()
    assert n["zone_id"] == z["id"]
    assert client.delete(f"/api/zones/{z['id']}").status_code == 204
    after = client.get(f"/api/nodes/{n['id']}")
    assert after.status_code == 200 and after.json()["zone_id"] is None
