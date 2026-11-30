from fastapi.testclient import TestClient

from gridhaven.docs.search import search


def mk(client: TestClient, title: str, body: str = "", **kw) -> dict:  # type: ignore[no-untyped-def]
    r = client.post("/api/pages", json={"title": title, "body_md": body, **kw})
    assert r.status_code == 201, r.text
    return r.json()


def test_create_update_conflict(client: TestClient) -> None:
    p = mk(client, "Home Lab", "hi")
    assert p["rev"] == 1 and p["slug"] == "home-lab"
    r = client.put(
        f"/api/pages/{p['id']}", json={"title": "Home Lab", "body_md": "v2", "base_rev": 1}
    )
    assert r.status_code == 200 and r.json()["rev"] == 2
    r = client.put(
        f"/api/pages/{p['id']}", json={"title": "Home Lab", "body_md": "v3", "base_rev": 1}
    )
    assert r.status_code == 409
    assert r.json() == {"detail": "conflict", "current_rev": 2}
    r = client.put(
        f"/api/pages/{p['id']}", json={"title": "Home Lab", "body_md": "v2", "base_rev": 2}
    )
    assert r.status_code == 200 and r.json()["rev"] == 2


def test_create_errors(client: TestClient) -> None:
    mk(client, "Dup")
    assert client.post("/api/pages", json={"title": "Dup"}).status_code == 409
    assert client.post("/api/pages", json={"title": "!!!"}).status_code == 422
    assert client.post("/api/pages", json={"title": "X", "node_id": 9999}).status_code == 422


def test_revisions_and_restore(client: TestClient) -> None:
    p = mk(client, "Doc", "one")
    client.put(f"/api/pages/{p['id']}", json={"title": "Doc 2", "body_md": "two", "base_rev": 1})
    revs = client.get(f"/api/pages/{p['id']}/revisions").json()
    assert [r["rev"] for r in revs] == [2, 1]
    assert revs[1]["size"] == 3
    assert client.get(f"/api/pages/{p['id']}/revisions/1").json()["body_md"] == "one"
    assert client.get(f"/api/pages/{p['id']}/revisions/9").status_code == 404
    assert (
        client.post(f"/api/pages/{p['id']}/revisions/1/restore", json={"base_rev": 1}).status_code
        == 409
    )
    r = client.post(f"/api/pages/{p['id']}/revisions/1/restore", json={"base_rev": 2})
    assert r.status_code == 200
    assert r.json()["rev"] == 3 and r.json()["body_md"] == "one" and r.json()["title"] == "Doc"
    assert len(client.get(f"/api/pages/{p['id']}/revisions").json()) == 3


def test_links_and_backlinks(client: TestClient) -> None:
    a = mk(client, "Page A", "see [[Page B]] and [[nas|the NAS]] and `[[code]]`")
    b = mk(client, "Page B")
    links = {x["slug"]: x for x in client.get(f"/api/pages/{a['id']}").json()["links"]}
    assert set(links) == {"page-b", "nas"}
    assert links["page-b"]["exists"] and links["page-b"]["title"] == "Page B"
    assert not links["nas"]["exists"] and links["nas"]["title"] is None
    back = client.get(f"/api/pages/by-slug/{b['slug']}").json()["backlinks"]
    assert [x["id"] for x in back] == [a["id"]]
    mk(client, "NAS")
    links = client.get(f"/api/pages/{a['id']}").json()["links"]
    assert all(x["exists"] for x in links)


def test_list_filter(client: TestClient) -> None:
    mk(client, "banana")
    mk(client, "Apple")
    assert [p["title"] for p in client.get("/api/pages").json()] == ["Apple", "banana"]
    assert [p["title"] for p in client.get("/api/pages?q=NAN").json()] == ["banana"]
    assert client.get("/api/pages?q=%25").json() == []


def test_search(client: TestClient) -> None:
    p = mk(client, "Storage", "pool on ext4")
    assert client.get("/api/search?q=zfs").json() == []
    client.put(
        f"/api/pages/{p['id']}", json={"title": "Storage", "body_md": "pool on ZFS", "base_rev": 1}
    )
    hits = client.get("/api/search?q=zfs").json()
    assert [h["page_id"] for h in hits] == [p["id"]]
    assert "<mark>" in hits[0]["snippet"]
    assert client.get("/api/search", params={"q": '"foo('}).status_code == 200
    assert client.get("/api/search?q=%20").json() == []
    assert client.get("/api/search?q=x&limit=0").status_code == 422
    client.delete(f"/api/pages/{p['id']}")
    assert client.get("/api/search?q=zfs").json() == []
    assert client.get(f"/api/pages/{p['id']}").status_code == 404


def test_search_prefix(client: TestClient) -> None:
    p = mk(client, "Network", "The router forwards traffic")
    hits = client.get("/api/search?q=rout").json()
    assert [h["page_id"] for h in hits] == [p["id"]]
    assert "<mark>" in hits[0]["snippet"]
    assert client.get("/api/search?q=").json() == []
    for q in ['a"b', "*", 'rout"*', '"', "foo*bar"]:
        assert client.get("/api/search", params={"q": q}).status_code == 200


def test_node_page(client: TestClient) -> None:
    c = client.post("/api/canvases", json={"name": "c"}).json()
    n = client.post(
        f"/api/canvases/{c['id']}/nodes", json={"label": "pve", "type": "server"}
    ).json()
    assert client.get(f"/api/nodes/{n['id']}/page").status_code == 404
    p = mk(client, "pve docs", node_id=n["id"])
    assert client.get(f"/api/nodes/{n['id']}/page").json()["id"] == p["id"]
    assert client.post("/api/pages", json={"title": "other", "node_id": n["id"]}).status_code == 409
    assert client.delete(f"/api/nodes/{n['id']}").status_code == 204
    assert client.get(f"/api/pages/{p['id']}").json()["node_id"] is None


def test_seeded_pages_searchable(session, monkeypatch) -> None:  # type: ignore[no-untyped-def]
    from gridhaven.seed import seed_demo

    seed_demo(session)
    assert search(session, "pve-01")


def test_openapi_tag(client: TestClient) -> None:
    spec = client.get("/api/openapi.json").json()
    paths = [
        (p, m) for p, ops in spec["paths"].items() for m, o in ops.items() if "pages" in o["tags"]
    ]
    assert len(paths) == 11
