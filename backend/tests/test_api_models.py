from pathlib import Path

import pytest
import yaml
from fastapi.testclient import TestClient

from gridhaven.catalog import loader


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


def test_export_yaml_round_trip(client: TestClient) -> None:
    import yaml

    res = client.get("/api/models/mikrotik-crs326-24g-2s/yaml")
    assert res.status_code == 200
    assert res.headers["content-type"] == "text/yaml; charset=utf-8"
    assert (
        res.headers["content-disposition"] == 'attachment; filename="mikrotik-crs326-24g-2s.yaml"'
    )
    original = client.get("/api/models/mikrotik-crs326-24g-2s").json()
    text = res.text.replace("slug: mikrotik-crs326-24g-2s", "slug: my-copy")
    created = client.post("/api/models/import", json={"yaml": text})
    assert created.status_code == 201, created.text
    assert created.json()["builtin"] is False
    assert created.json()["groups"] == original["groups"]
    assert created.json()["ports"] == original["ports"]
    again = client.get("/api/models/my-copy/yaml")
    assert again.status_code == 200 and yaml.safe_load(again.text)["slug"] == "my-copy"
    assert client.get("/api/models/nope-nope/yaml").status_code == 404


def test_import_errors(client: TestClient) -> None:
    def imp(text: str, **kw):
        return client.post("/api/models/import", json={"yaml": text, **kw})

    assert imp("a: [unclosed").status_code == 422
    res = imp("- just\n- a list\n")
    assert res.status_code == 422 and "mapping" in res.json()["detail"]
    res = imp("slug: bad slug\nvendor: A\nname: B\nkind: switch\n")
    assert res.status_code == 422 and "slug" in res.json()["detail"]
    res = imp("slug: no-ports\nvendor: A\nname: B\nkind: switch\ngroups: []\n")
    assert res.status_code == 422 and "ports" in res.json()["detail"]
    assert imp("!!python/object/apply:os.system ['true']").status_code == 422
    assert imp("x: !!python/name:os.system\n").status_code == 422
    assert imp("# " + "x" * 70_000).status_code in (413, 422)


def test_import_conflicts(client: TestClient) -> None:
    import yaml

    def text(slug: str, name: str = "Box") -> str:
        return yaml.safe_dump(body(slug, name=name))

    res = client.post("/api/models/import", json={"yaml": text("tplink-tl-sg108e")})
    assert res.status_code == 403
    assert client.post("/api/models/import", json={"yaml": text("imp-box")}).status_code == 201
    dup = client.post("/api/models/import", json={"yaml": text("imp-box", "Other")})
    assert dup.status_code == 409
    over = client.post(
        "/api/models/import", json={"yaml": text("imp-box", "Other"), "overwrite": True}
    )
    assert over.status_code == 200 and over.json()["name"] == "Other"
    assert client.get("/api/models/imp-box").json()["name"] == "Other"


def test_import_requires_auth(anon_client: TestClient) -> None:
    assert anon_client.post("/api/models/import", json={"yaml": "a: 1"}).status_code == 401


SPECS = {
    "family": "Tiny",
    "form_factor": "tiny",
    "ram": {"type": "DDR4", "max_gb": 64},
    "storage": {"bays_25": 1},
    "nics": [{"count": 1, "speed_mbps": 1000}, {"count": 1, "speed_mbps": 2500}],
    "source": "https://example.com/s",
    "verified": True,
}


def test_specs_create_get_put(client: TestClient) -> None:
    res = client.post("/api/models", json=body("spec-box", specs=SPECS))
    assert res.status_code == 201, res.text
    got = client.get("/api/models/spec-box").json()["specs"]
    assert got["family"] == "Tiny" and [(n["count"], n["speed_mbps"]) for n in got["nics"]] == [
        (1, 1000),
        (1, 2500),
    ]
    assert got["source"] == SPECS["source"] and got["verified"] is True
    row = next(i for i in client.get("/api/models").json() if i["slug"] == "spec-box")
    assert row["form_factor"] == "tiny" and row["ram_max_gb"] == 64
    assert row["has_25_bay"] is True and row["max_nic_mbps"] == 2500
    assert row["family"] == "Tiny"
    put = client.put("/api/models/spec-box", json=body("spec-box", specs={"form_factor": "sff"}))
    assert put.status_code == 200
    assert client.get("/api/models/spec-box").json()["specs"]["form_factor"] == "sff"
    client.put("/api/models/spec-box", json=body("spec-box"))
    assert client.get("/api/models/spec-box").json()["specs"] is None


def test_specs_yaml_round_trip(client: TestClient) -> None:
    client.post("/api/models", json=body("spec-yaml", specs=SPECS))
    text = client.get("/api/models/spec-yaml/yaml").text
    client.delete("/api/models/spec-yaml")
    res = client.post("/api/models/import", json={"yaml": text})
    assert res.status_code == 201, res.text
    got = client.get("/api/models/spec-yaml").json()["specs"]
    assert got["ram"]["max_gb"] == 64 and got["verified"] is True


def test_specs_invalid_rejected(client: TestClient) -> None:
    res = client.post("/api/models", json=body("spec-bad", specs={"verified": True}))
    assert res.status_code == 422


def test_plain_model_summary_defaults(client: TestClient) -> None:
    client.post("/api/models", json=body("plain-box"))
    row = next(i for i in client.get("/api/models").json() if i["slug"] == "plain-box")
    assert row["form_factor"] is None and row["has_25_bay"] is False
    assert row["ram_max_gb"] is None and row["max_nic_mbps"] is None


def test_clone_builtin_copies_specs(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    fam = {
        "vendor": "Lenovo",
        "family": "Fam",
        "models": [{**body("fam-one", specs={"form_factor": "tiny"}), "vendor": "x"}],
    }
    (tmp_path / "fam.yaml").write_text(yaml.safe_dump(fam))
    monkeypatch.setattr(loader, "FAMILY_DIR", tmp_path)
    loader.load_builtin.cache_clear()
    try:
        res = client.post("/api/models/fam-one/clone", json={"slug": "fam-copy", "name": "Copy"})
        assert res.status_code == 201, res.text
        specs = client.get("/api/models/fam-copy").json()["specs"]
        assert specs["form_factor"] == "tiny" and specs["family"] == "Fam"
        assert client.get("/api/models/fam-one").json()["builtin"] is True
    finally:
        loader.load_builtin.cache_clear()
