from fastapi.testclient import TestClient
from test_api_cables import cable, end, lab, links


def two_cables(client: TestClient):  # type: ignore[no-untyped-def]
    cid, sw, srv, nas, panel = lab(client)
    ports = [("lan:1", "lan:1"), ("lan:2", "lan:2"), ("lan:3", "mgmt:1")]
    ids = [cable(client, cid, end(sw, x), end(srv, y)).json()["id"] for x, y in ports]
    return cid, sw, srv, nas, panel, ids


def bond(client: TestClient, cid: int, ids: list[int], name: str = "bond0"):  # type: ignore[no-untyped-def]
    return client.post(f"/api/canvases/{cid}/bonds", json={"name": name, "cable_ids": ids})


def cables(client: TestClient, cid: int) -> dict[int, dict]:
    return {c["id"]: c for c in client.get(f"/api/canvases/{cid}/cables").json()}


def test_create_replaces_member_links(client: TestClient) -> None:
    cid, sw, srv, _, _, ids = two_cables(client)
    assert len(links(client, cid)) == 3
    res = bond(client, cid, ids[:2])
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["cable_ids"] == ids[:2] and body["mode"] == "lacp"
    assert body["a_node_id"] < body["b_node_id"]
    ls = links(client, cid)
    mine = [x for x in ls if x["id"] == body["link_id"]][0]
    assert mine["member_count"] == 2 and mine["bond_id"] == body["id"]
    assert mine["label"] == "bond0 (2x)"
    assert len(ls) == 2
    cs = cables(client, cid)
    for i in ids[:2]:
        assert cs[i]["bond_id"] == body["id"] and cs[i]["link_id"] is None
    assert cs[ids[2]]["bond_id"] is None
    detail = client.get(f"/api/canvases/{cid}").json()["links"]
    assert {x["member_count"] for x in detail} == {0, 2}
    assert client.get(f"/api/canvases/{cid}/bonds").json()[0]["id"] == body["id"]


def test_validation(client: TestClient) -> None:
    cid, sw, srv, nas, panel, ids = two_cables(client)
    other = cable(client, cid, end(sw, "lan:9"), end(nas, "lan:1")).json()["id"]
    assert bond(client, cid, [ids[0], other]).status_code == 422
    assert bond(client, cid, [ids[0]]).status_code == 422
    assert bond(client, cid, [ids[0], ids[0]]).status_code == 422
    assert bond(client, cid, [ids[0], 9999]).status_code == 422
    pc = cable(client, cid, end(panel, "ports:1"), end(sw, "lan:10")).json()["id"]
    pc2 = cable(client, cid, end(panel, "ports:2"), end(sw, "lan:11")).json()["id"]
    assert bond(client, cid, [pc, pc2]).status_code == 422
    assert bond(client, cid, ids[:2]).status_code == 201
    assert bond(client, cid, ids[1:]).status_code == 409


def test_patch_name_and_members(client: TestClient) -> None:
    cid, _, _, _, _, ids = two_cables(client)
    b = bond(client, cid, ids[:2]).json()
    url = f"/api/bonds/{b['id']}"
    res = client.patch(url, json={"name": "uplink", "mode": "static"})
    assert res.status_code == 200 and res.json()["mode"] == "static"
    assert any(x["label"] == "uplink (2x)" for x in links(client, cid))
    res = client.patch(url, json={"cable_ids": ids})
    assert res.json()["cable_ids"] == ids
    assert any(x["label"] == "uplink (3x)" for x in links(client, cid))
    assert len(links(client, cid)) == 1
    res = client.patch(url, json={"cable_ids": ids[:2]})
    assert res.status_code == 200
    cs = cables(client, cid)
    assert cs[ids[2]]["bond_id"] is None and cs[ids[2]]["link_id"] is not None
    assert len(links(client, cid)) == 2
    assert client.patch(url, json={"cable_ids": ids[:1]}).status_code == 422
    assert client.patch(url, json={"name": None}).status_code == 422
    assert client.patch("/api/bonds/999", json={"name": "x"}).status_code == 404


def test_delete_restores_links(client: TestClient) -> None:
    cid, _, _, _, _, ids = two_cables(client)
    b = bond(client, cid, ids).json()
    assert client.delete(f"/api/bonds/{b['id']}").status_code == 204
    ls = links(client, cid)
    assert len(ls) == 3 and all(x["bond_id"] is None for x in ls)
    assert all(x["label"].startswith("sw lan:") for x in ls)
    assert all(c["bond_id"] is None and c["link_id"] for c in cables(client, cid).values())
    assert client.get(f"/api/canvases/{cid}/bonds").json() == []


def test_deleting_member_cable(client: TestClient) -> None:
    cid, _, _, _, _, ids = two_cables(client)
    b = bond(client, cid, ids).json()
    assert client.delete(f"/api/cables/{ids[0]}").status_code == 204
    assert client.get(f"/api/canvases/{cid}/bonds").json()[0]["cable_ids"] == ids[1:]
    assert any(x["label"] == "bond0 (2x)" for x in links(client, cid))
    assert client.delete(f"/api/cables/{ids[1]}").status_code == 204
    assert client.get(f"/api/canvases/{cid}/bonds").json() == []
    ls = links(client, cid)
    remaining = cables(client, cid)
    assert len(ls) == 1 and remaining[ids[2]]["link_id"] == ls[0]["id"]
    assert remaining[ids[2]]["bond_id"] is None
    assert b["link_id"] != ls[0]["id"]


def test_bond_link_cannot_be_deleted(client: TestClient) -> None:
    cid, _, _, _, _, ids = two_cables(client)
    b = bond(client, cid, ids[:2]).json()
    res = client.delete(f"/api/links/{b['link_id']}")
    assert res.status_code == 409 and res.json()["detail"] == "link belongs to a bond"


def test_share_key_reads_only(client: TestClient) -> None:
    cid, _, _, _, _, ids = two_cables(client)
    key = client.post("/api/share").json()["key"]
    client.cookies.clear()
    h = {"X-Share-Key": key}
    assert client.get(f"/api/canvases/{cid}/bonds", headers=h).status_code == 200
    res = client.post(f"/api/canvases/{cid}/bonds", json={"name": "b", "cable_ids": ids}, headers=h)
    assert res.status_code == 403


def test_requires_auth(anon_client: TestClient) -> None:
    for method, path in [
        ("get", "/api/canvases/1/bonds"),
        ("post", "/api/canvases/1/bonds"),
        ("patch", "/api/bonds/1"),
        ("delete", "/api/bonds/1"),
    ]:
        assert getattr(anon_client, method)(path).status_code == 401, path
