import pytest
from fastapi.testclient import TestClient

from gridhaven.catalog import loader

NETGEAR = [
    "netgear-gs105", "netgear-gs108", "netgear-gs305", "netgear-xs505m", "netgear-xs508m",
    "netgear-gs108e", "netgear-gs116e", "netgear-gs308e", "netgear-gs308ep", "netgear-gs316ep",
    "netgear-gs110emx", "netgear-xs708e", "netgear-ms108eup",
    "netgear-gs324tp", "netgear-gs724t", "netgear-gs748t", "netgear-xs712t",
    "netgear-ms510tx", "netgear-ms510txpp", "netgear-ms510txup",
]  # fmt: skip


def test_netgear_count() -> None:
    assert len(set(NETGEAR)) == 20
    catalog = loader.load_builtin()
    assert all(slug in catalog for slug in NETGEAR)
    assert "netgear-gs308" in catalog


@pytest.mark.parametrize("slug", NETGEAR)
def test_netgear_model(slug: str) -> None:
    model = loader.load_builtin()[slug]
    specs = model.specs
    assert specs is not None
    assert model.kind == "switch" and model.vendor == "Netgear"
    assert specs.family in {"Unmanaged", "Plus", "Smart"}
    assert specs.form_factor in ("desktop_switch", "rack_switch")
    assert (model.height_u == 1) == (specs.form_factor == "rack_switch")
    assert specs.source and specs.source.startswith(
        ("https://www.netgear.com/", "https://www.downloads.netgear.com/")
    )
    if any(g.poe for g in model.groups):
        assert specs.poe_budget_w


def _ports(slug: str):
    return loader.expand_ports(loader.load_builtin()[slug])


def _count(slug: str, *types: str) -> int:
    return sum(1 for p in _ports(slug) if p.type in types)


def test_front_panels() -> None:
    assert len(_ports("netgear-gs105")) == 5
    assert len(_ports("netgear-gs748t")) == 52
    assert len(_ports("netgear-gs324tp")) == 26
    assert sum(p.poe for p in _ports("netgear-gs308ep")) == 8
    assert sum(p.poe for p in _ports("netgear-gs316ep")) == 15
    assert _count("netgear-gs748t", "sfp", "sfp_plus") == 4
    assert _count("netgear-xs712t", "sfp", "sfp_plus") == 2


def test_api_lists_netgear(client: TestClient) -> None:
    items = {i["slug"]: i for i in client.get("/api/models").json()}
    for slug in NETGEAR:
        item = items[slug]
        assert item["builtin"] is True and item["family"] and item["form_factor"]


def test_netgear_read_only(client: TestClient) -> None:
    body = {"slug": "netgear-gs108", "vendor": "Netgear", "name": "x", "kind": "switch",
            "groups": [{"id": "lan", "type": "rj45", "count": 1}]}  # fmt: skip
    assert client.put("/api/models/netgear-gs108", json=body).status_code == 403
    assert client.delete("/api/models/netgear-gs108").status_code == 403
