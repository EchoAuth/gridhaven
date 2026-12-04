import csv
import io

from fastapi.testclient import TestClient
from test_api_nodes import canvas, node


def specs(client: TestClient, nid: int, body: dict) -> None:
    assert client.put(f"/api/nodes/{nid}/specs", json=body).status_code == 200


def seed(client: TestClient) -> dict[str, int]:
    cid = canvas(client)
    zid = client.post(f"/api/canvases/{cid}/zones", json={"name": "Rack", "kind": "zone"}).json()[
        "id"
    ]
    a = node(client, cid, "alpha", "server", zone_id=zid, meta={"tags": ["prod"]})["id"]
    b = node(client, cid, "bravo", "server")["id"]
    c = node(client, cid, "charlie", "vm")["id"]
    d = node(client, cid, "delta", "server")["id"]  # no specs
    node(client, cid, "switch", "switch")  # not host-like, no specs: absent
    specs(
        client,
        a,
        {
            "cpu_cores": 6,
            "cpu_threads": 12,
            "ram_installed_gb": 32,
            "storage": [{"device": "n0", "size_gb": 512}, {"device": "n1", "size_gb": 512}],
            "nics": [{"name": "eno1"}],
        },
    )
    specs(client, b, {"cpu_cores": 4, "cpu_threads": 4, "ram_installed_gb": 64})
    specs(client, c, {"cpu_cores": 8, "cpu_threads": 8, "ram_installed_gb": 16})
    return {"a": a, "b": b, "c": c, "d": d, "zone": zid}


def test_totals_and_rows(client: TestClient) -> None:
    ids = seed(client)
    body = client.get("/api/hardware").json()
    assert body["totals"] == {
        "devices": 4,
        "with_specs": 3,
        "cores": 18,
        "threads": 24,
        "ram_gb": 112,
        "storage_gb": 1024,
    }
    assert [r["name"] for r in body["rows"]] == ["alpha", "bravo", "charlie", "delta"]
    alpha = body["rows"][0]
    assert alpha["node_id"] == ids["a"] and alpha["storage_count"] == 2
    assert alpha["storage_gb"] == 1024 and alpha["nic_count"] == 1
    assert alpha["zone_id"] == ids["zone"] and alpha["cpu_model"] is None


def test_sort_and_filters(client: TestClient) -> None:
    ids = seed(client)

    def names(**params) -> list[str]:  # type: ignore[no-untyped-def]
        res = client.get("/api/hardware", params=params)
        assert res.status_code == 200
        return [r["name"] for r in res.json()["rows"]]

    assert names(sort="cores", dir="desc") == ["charlie", "alpha", "bravo", "delta"]
    assert names(sort="cores") == ["bravo", "alpha", "charlie", "delta"]
    assert names(sort="ram", dir="desc") == ["bravo", "alpha", "charlie", "delta"]
    assert names(sort="storage", dir="desc") == ["alpha", "bravo", "charlie", "delta"]
    assert names(sort="name", dir="desc") == ["delta", "charlie", "bravo", "alpha"]
    assert names(zone_id=ids["zone"]) == ["alpha"]
    assert names(tag="PROD") == ["alpha"]
    assert names(tag="none") == []
    totals = client.get("/api/hardware", params={"zone_id": ids["zone"]}).json()["totals"]
    assert totals["devices"] == 1 and totals["cores"] == 6
    assert client.get("/api/hardware", params={"sort": "bogus"}).status_code == 422


def test_csv(client: TestClient) -> None:
    seed(client)
    res = client.get("/api/hardware.csv", params={"sort": "cores"})
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("text/csv")
    assert res.headers["content-disposition"] == 'attachment; filename="hardware.csv"'
    lines = list(csv.reader(io.StringIO(res.text)))
    assert lines[0] == [
        "node_id",
        "name",
        "canvas_id",
        "zone_id",
        "model_slug",
        "cpu_model",
        "cpu_cores",
        "cpu_threads",
        "ram_installed_gb",
        "ram_slots_free",
        "storage_gb",
        "storage_count",
        "nic_count",
    ]
    assert len(lines) == 5
    assert lines[1][1] == "bravo" and lines[1][6] == "4"
    only = client.get("/api/hardware.csv", params={"tag": "prod"}).text.splitlines()
    assert len(only) == 2


def test_auth_and_share(client: TestClient) -> None:
    seed(client)
    key = client.post("/api/share").json()["key"]
    client.cookies.clear()
    for path in ("/api/hardware", "/api/hardware.csv"):
        assert client.get(path).status_code == 401
        assert client.get(path, headers={"X-Share-Key": key}).status_code == 200
