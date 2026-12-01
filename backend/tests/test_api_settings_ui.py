from fastapi.testclient import TestClient


def ui(theme: str = "system", pattern: str = "theme", link: str = "curved") -> dict:
    return {"theme": theme, "canvas_pattern": pattern, "link_style": link}


def test_default_is_system(client: TestClient):
    res = client.get("/api/settings/ui")
    assert res.status_code == 200
    assert res.json() == ui("system", "theme", "curved")


def test_put_then_get_round_trip(client: TestClient):
    both = ui("dusk", "theme", "curved")
    assert client.put("/api/settings/ui", json={"theme": "dusk"}).json() == both
    assert client.get("/api/settings/ui").json() == ui("dusk", "theme", "curved")
    assert client.put("/api/settings/ui", json={"theme": "ink"}).status_code == 200
    assert client.get("/api/settings/ui").json() == ui("ink", "theme", "curved")


def test_rejects_unknown_and_missing(client: TestClient):
    assert client.put("/api/settings/ui", json={"theme": "neon"}).status_code == 422
    assert client.get("/api/settings/ui").json() == ui("system", "theme", "curved")


def test_canvas_pattern_default_round_trip_and_partial(client: TestClient):
    assert client.get("/api/settings/ui").json()["canvas_pattern"] == "theme"
    res = client.put("/api/settings/ui", json={"canvas_pattern": "grid", "link_style": "curved"})
    assert res.json() == ui("system", "grid", "curved")
    # a theme-only body leaves the pattern alone
    res = client.put("/api/settings/ui", json={"theme": "dusk"})
    assert res.json() == ui("dusk", "grid", "curved")
    # a pattern-only body leaves the theme alone
    res = client.put("/api/settings/ui", json={"canvas_pattern": "none", "link_style": "curved"})
    assert res.json() == ui("dusk", "none", "curved")
    assert client.get("/api/settings/ui").json() == ui("dusk", "none", "curved")
    # an empty body writes nothing
    empty = client.put("/api/settings/ui", json={})
    assert empty.json() == ui("dusk", "none", "curved")


def test_rejects_bad_pattern(client: TestClient):
    assert (
        client.put(
            "/api/settings/ui", json={"canvas_pattern": "stripes", "link_style": "curved"}
        ).status_code
        == 422
    )
    assert client.get("/api/settings/ui").json()["canvas_pattern"] == "theme"


def test_invalid_stored_values_read_as_default(client: TestClient, session):
    from gridhaven.models import Setting

    session.add(Setting(key="ui.canvas_pattern", value_json="stripes"))
    session.add(Setting(key="ui.theme", value_json=7))
    session.commit()
    assert client.get("/api/settings/ui").json() == ui("system", "theme", "curved")


def test_link_style_default_round_trip_and_partial(client: TestClient):
    assert client.get("/api/settings/ui").json()["link_style"] == "curved"
    res = client.put("/api/settings/ui", json={"link_style": "orthogonal"})
    assert res.json()["link_style"] == "orthogonal"
    assert client.get("/api/settings/ui").json()["link_style"] == "orthogonal"
    res = client.put("/api/settings/ui", json={"theme": "ink"})
    assert res.json() == ui("ink", "theme", "orthogonal")
    res = client.put("/api/settings/ui", json={"link_style": "curved"})
    assert res.json() == ui("ink", "theme", "curved")


def test_rejects_bad_link_style(client: TestClient):
    assert client.put("/api/settings/ui", json={"link_style": "zigzag"}).status_code == 422
    assert client.get("/api/settings/ui").json()["link_style"] == "curved"


def test_corrupt_link_style_reads_as_curved(client: TestClient, session):
    from gridhaven.models import Setting

    session.add(Setting(key="ui.link_style", value_json="zigzag"))
    session.commit()
    assert client.get("/api/settings/ui").json()["link_style"] == "curved"


def test_requires_login(anon_client: TestClient):
    assert anon_client.get("/api/settings/ui").status_code == 401
    assert anon_client.put("/api/settings/ui", json={"theme": "ink"}).status_code == 401
    assert (
        anon_client.put(
            "/api/settings/ui", json={"canvas_pattern": "dots", "link_style": "curved"}
        ).status_code
        == 401
    )


def test_share_key_cannot_put(client: TestClient):
    key = client.post("/api/share").json()["key"]
    client.cookies.clear()
    res = client.put("/api/settings/ui", json={"theme": "ink"}, headers={"X-Share-Key": key})
    assert res.status_code == 403


def test_bearer_token_works(client: TestClient):
    token = client.post("/api/tokens", json={"name": "ci"}).json()["token"]
    client.cookies.clear()
    h = {"Authorization": f"Bearer {token}"}
    assert client.put("/api/settings/ui", json={"theme": "paper"}, headers=h).status_code == 200
    res = client.get("/api/settings/ui", headers=h)
    assert res.json() == ui("paper", "theme", "curved")
