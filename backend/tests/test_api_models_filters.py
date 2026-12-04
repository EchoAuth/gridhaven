from fastapi.testclient import TestClient


def ids(res) -> list[dict]:
    assert res.status_code == 200, res.text
    return res.json()


def slugs(res) -> set[str]:
    return {i["slug"] for i in ids(res)}


def test_vendor_and_family_case_insensitive(client: TestClient) -> None:
    allm = ids(client.get("/api/models"))
    res = ids(client.get("/api/models", params={"vendor": "LENOVO"}))
    assert res and all(i["vendor"] == "Lenovo" for i in res)
    assert len(res) < len(allm)
    fam = next(i["family"] for i in allm if i["family"])
    res = ids(client.get("/api/models", params={"family": fam.upper()}))
    assert res and all(i["family"] == fam for i in res)


def test_form_factor_and_ram(client: TestClient) -> None:
    res = ids(client.get("/api/models", params={"form_factor": "tiny"}))
    assert res and all(i["form_factor"] == "tiny" for i in res)
    res = ids(client.get("/api/models", params={"ram_min_gb": 64}))
    assert res and all(i["ram_max_gb"] >= 64 for i in res)


def user_model(client: TestClient, slug: str, nic: int, bay: int) -> None:
    body = {
        "slug": slug,
        "vendor": "Acme",
        "name": slug,
        "kind": "mini_pc",
        "height_u": 1,
        "groups": [{"id": "lan", "type": "rj45", "count": 2}],
        "specs": {
            "family": "Acme Box",
            "form_factor": "tiny",
            "ram": {"max_gb": 96, "slots": 2},
            "storage": {"bays_25": bay},
            "nics": [{"count": 1, "speed_mbps": nic}],
        },
    }
    res = client.post("/api/models", json=body)
    assert res.status_code == 201, res.text


def test_bay_and_nic(client: TestClient) -> None:
    user_model(client, "acme-fast", 2500, 1)
    user_model(client, "acme-slow", 1000, 1)
    res = client.get("/api/models", params={"bay_25": "true"})
    assert ids(res) and all(i["has_25_bay"] for i in ids(res))
    assert {"acme-fast", "acme-slow"} <= slugs(res)
    res = client.get("/api/models", params={"nic_min_mbps": 2500})
    assert all(i["max_nic_mbps"] >= 2500 for i in ids(res))
    got = slugs(res)
    assert "acme-fast" in got
    assert "acme-slow" not in got


def test_combined(client: TestClient) -> None:
    res = ids(client.get("/api/models", params={"form_factor": "tiny", "ram_min_gb": 64}))
    assert all(i["form_factor"] == "tiny" and i["ram_max_gb"] >= 64 for i in res)
    user_model(client, "acme-fast", 2500, 1)
    user_model(client, "acme-nobay", 2500, 0)
    res = client.get("/api/models", params={"bay_25": "true", "nic_min_mbps": 2500})
    assert all(i["has_25_bay"] and i["max_nic_mbps"] >= 2500 for i in ids(res))
    got = slugs(res)
    assert "acme-fast" in got
    assert "acme-nobay" not in got
    res = ids(client.get("/api/models", params={"vendor": "lenovo", "kind": "switch"}))
    assert all(i["vendor"].lower() == "lenovo" and i["kind"] == "switch" for i in res)


def test_no_spec_models_excluded(client: TestClient) -> None:
    allm = ids(client.get("/api/models"))
    nospec = [i for i in allm if i["ram_max_gb"] is None and i["max_nic_mbps"] is None]
    assert nospec
    for params in ({"ram_min_gb": 0}, {"nic_min_mbps": 0}):
        got = {i["slug"] for i in ids(client.get("/api/models", params=params))}
        assert not got & {i["slug"] for i in nospec}
    got = {i["slug"] for i in ids(client.get("/api/models", params={"form_factor": "tiny"}))}
    assert not got & {i["slug"] for i in allm if i["form_factor"] is None}


def test_bad_form_factor(client: TestClient) -> None:
    assert client.get("/api/models", params={"form_factor": "huge"}).status_code == 422


def test_facets(client: TestClient) -> None:
    res = client.get("/api/models/facets")
    assert res.status_code == 200
    data = res.json()
    for v in ["Lenovo", "Dell", "Netgear", "TP-Link", "Ubiquiti", "MikroTik", "Zyxel"]:
        assert v in data["vendors"]
    assert data["vendors"] == sorted(set(data["vendors"]), key=str.lower)
    assert data["families"] == sorted(set(data["families"]), key=str.lower)
    assert "tiny" in data["form_factors"]
    user_model(client, "acme-fast", 2500, 1)
    data = client.get("/api/models/facets").json()
    assert "Acme Box" in data["families"]
