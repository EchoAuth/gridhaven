from fastapi.testclient import TestClient


def _fixture(client: TestClient) -> tuple[int, int]:
    cid = client.post("/api/canvases", json={"name": "Lab"}).json()["id"]
    zid = client.post(f"/api/canvases/{cid}/zones", json={"name": "Servers"}).json()["id"]
    return cid, zid


def _put(client: TestClient, cid: int, zone: dict):  # type: ignore[no-untyped-def]
    body = {"viewport": {"x": 0, "y": 0, "zoom": 1}, "zones": [zone]}
    return client.put(f"/api/canvases/{cid}/layout", json=body)


def _geo(zid: int, **extra) -> dict:  # type: ignore[no-untyped-def]
    return {"id": zid, "x": 1, "y": 2, "width": 400, "height": 300, **extra}


def test_put_layout_collapsed_round_trips(client: TestClient) -> None:
    cid, zid = _fixture(client)
    assert client.get(f"/api/canvases/{cid}/layout").json()["zones"][0]["collapsed"] is False
    res = _put(client, cid, _geo(zid, collapsed=True))
    assert res.status_code == 200 and res.json()["zones"][0]["collapsed"] is True
    assert client.get(f"/api/canvases/{cid}/layout").json()["zones"][0]["collapsed"] is True
    assert client.get(f"/api/zones/{zid}").json()["collapsed"] is True
    zone = client.get(f"/api/canvases/{cid}").json()["zones"][0]
    assert zone["collapsed"] is True and zone["width"] == 400


def test_omitted_or_null_collapsed_keeps_value(client: TestClient) -> None:
    cid, zid = _fixture(client)
    _put(client, cid, _geo(zid, collapsed=True))
    _put(client, cid, _geo(zid, x=9))
    assert client.get(f"/api/zones/{zid}").json()["collapsed"] is True
    _put(client, cid, _geo(zid, collapsed=None))
    assert client.get(f"/api/zones/{zid}").json()["collapsed"] is True
    _put(client, cid, _geo(zid, collapsed=False))
    assert client.get(f"/api/zones/{zid}").json()["collapsed"] is False


def test_zone_patch_toggles_collapsed(client: TestClient) -> None:
    _, zid = _fixture(client)
    assert client.patch(f"/api/zones/{zid}", json={"collapsed": True}).json()["collapsed"] is True
    assert client.patch(f"/api/zones/{zid}", json={"name": "S"}).json()["collapsed"] is True
    assert client.patch(f"/api/zones/{zid}", json={"collapsed": False}).json()["collapsed"] is False


def test_import_layout_file_without_collapsed(client: TestClient) -> None:
    cid, zid = _fixture(client)
    _put(client, cid, _geo(zid, collapsed=True))
    exported = client.get(f"/api/canvases/{cid}/layout/export").json()
    assert exported["layout"]["zones"][0]["collapsed"] is True
    for z in exported["layout"]["zones"]:
        del z["collapsed"]
    res = client.post(f"/api/canvases/{cid}/layout/import", json=exported)
    assert res.status_code == 200
    assert res.json()["zones"][0]["collapsed"] is True
