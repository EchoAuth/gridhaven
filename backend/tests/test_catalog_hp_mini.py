import pytest
from fastapi.testclient import TestClient

from gridhaven.catalog import loader

PRODESK = [f"hp-prodesk-{s}-g{g}-mini" for s in (400, 600) for g in (3, 4, 5, 6)]
ELITEDESK = [f"hp-elitedesk-800-g{g}-mini" for g in (3, 4, 5, 6)]
ALL = PRODESK + ELITEDESK


def test_hp_count() -> None:
    assert len(ALL) == 12 and len(set(ALL)) == 12


@pytest.mark.parametrize("slug", ALL)
def test_hp_model(slug: str) -> None:
    model = loader.load_builtin()[slug]
    specs = model.specs
    assert specs is not None
    assert model.kind == "mini_pc"
    assert specs.form_factor == "mini"
    assert specs.family == ("ProDesk Mini" if slug in PRODESK else "EliteDesk Mini")
    assert specs.cpu_options and specs.ram and specs.ram.max_gb
    assert len(specs.nics) >= 1
    assert specs.source and specs.source.startswith(
        ("https://support.hp.com/", "https://www.hp.com/")
    )
    lan = next(g for g in model.groups if g.id == "lan")
    assert lan.count == sum(n.count for n in specs.nics) == 1


def test_api_lists_hp(client: TestClient) -> None:
    items = {i["slug"]: i for i in client.get("/api/models").json()}
    for slug in ALL:
        item = items[slug]
        assert item["builtin"] is True and item["family"]
        assert item["form_factor"] == "mini"


def test_hp_read_only(client: TestClient) -> None:
    slug = "hp-elitedesk-800-g4-mini"
    body = {"slug": slug, "vendor": "HP", "name": "x", "kind": "mini_pc",
            "groups": [{"id": "lan", "type": "rj45", "count": 1}]}  # fmt: skip
    assert client.put(f"/api/models/{slug}", json=body).status_code == 403
    assert client.delete(f"/api/models/{slug}").status_code == 403


def test_hp_vendor_filter(client: TestClient) -> None:
    res = client.get("/api/models", params={"vendor": "HP"})
    assert res.status_code == 200
    assert set(ALL) <= {i["slug"] for i in res.json()}
