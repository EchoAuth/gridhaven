import pytest
from fastapi.testclient import TestClient

from gridhaven.catalog import loader

OTHER = [
    "tplink-tl-sg105e", "tplink-tl-sg108e", "tplink-tl-sg116e", "tplink-tl-sg108pe",
    "tplink-tl-sg1016pe", "tplink-tl-sg2008", "tplink-tl-sg2210p", "tplink-tl-sg2428p",
    "tplink-tl-sg3428", "ubiquiti-usw-lite-8-poe", "ubiquiti-usw-lite-16-poe",
    "ubiquiti-usw-24-poe", "ubiquiti-usw-pro-24", "ubiquiti-usw-pro-24-poe",
    "ubiquiti-usw-aggregation", "mikrotik-crs305-1g-4s-in", "mikrotik-crs309-1g-8s-in",
    "mikrotik-crs326-24g-2s", "zyxel-gs1200-5", "zyxel-gs1200-8",
]  # fmt: skip
VENDORS = {"TP-Link", "Ubiquiti", "MikroTik", "Zyxel"}
DOMAINS = (
    "https://www.tp-link.com/", "https://static.tp-link.com/", "https://store.ui.com/",
    "https://techspecs.ui.com/", "https://www.ui.com/", "https://mikrotik.com/",
    "https://www.zyxel.com/",
)  # fmt: skip
MOVED = [
    "netgear-gs308", "tplink-tl-sg108e", "tplink-tl-sg2428p", "ubiquiti-usw-24-poe",
    "ubiquiti-usw-lite-8-poe", "mikrotik-crs326-24g-2s",
]  # fmt: skip


def test_other_count() -> None:
    assert len(set(OTHER)) == 20
    catalog = loader.load_builtin()
    assert all(slug in catalog for slug in OTHER)


@pytest.mark.parametrize("slug", OTHER)
def test_other_model(slug: str) -> None:
    model = loader.load_builtin()[slug]
    specs = model.specs
    assert specs is not None
    assert model.kind == "switch" and model.vendor in VENDORS
    assert specs.family
    assert specs.form_factor in ("desktop_switch", "rack_switch")
    assert model.height_u == (1 if specs.form_factor == "rack_switch" else 0)
    assert specs.source and specs.source.startswith(DOMAINS)
    if any(g.poe for g in model.groups):
        assert specs.poe_budget_w


def _ports(slug: str):
    return loader.expand_ports(loader.load_builtin()[slug])


def _count(slug: str, *types: str) -> int:
    return sum(1 for p in _ports(slug) if p.type in types)


def test_front_panels() -> None:
    assert len(_ports("tplink-tl-sg105e")) == 5
    assert len(_ports("tplink-tl-sg2428p")) == 28
    assert _count("tplink-tl-sg2428p", "sfp") == 4
    assert sum(p.poe for p in _ports("tplink-tl-sg2428p")) == 24
    assert sum(p.poe for p in _ports("tplink-tl-sg108pe")) == 4
    assert _count("ubiquiti-usw-aggregation", "sfp_plus") == 8
    assert _count("ubiquiti-usw-pro-24", "rj45") == 24
    assert _count("ubiquiti-usw-pro-24", "sfp_plus") == 2
    assert _count("mikrotik-crs305-1g-4s-in", "sfp_plus") == 4
    assert _count("mikrotik-crs305-1g-4s-in", "rj45") == 1
    assert _count("mikrotik-crs309-1g-8s-in", "sfp_plus") == 8
    assert _count("mikrotik-crs326-24g-2s", "rj45") == 24
    assert _count("mikrotik-crs326-24g-2s", "sfp_plus") == 2
    assert len(_ports("zyxel-gs1200-8")) == 8
    assert not any(p.poe for p in _ports("zyxel-gs1200-8"))


def test_moved_files_gone() -> None:
    names = {p.name for p in loader.BUILTIN_DIR.glob("*.yaml")}
    assert not names & {f"{s}.yaml" for s in MOVED}
    gs308 = loader.load_builtin()["netgear-gs308"]
    assert gs308.specs is not None and gs308.specs.family == "Unmanaged"


def test_api_lists_other(client: TestClient) -> None:
    items = {i["slug"]: i for i in client.get("/api/models").json()}
    for slug in OTHER:
        item = items[slug]
        assert item["builtin"] is True and item["family"] and item["form_factor"]


def test_other_read_only(client: TestClient) -> None:
    body = {"slug": "tplink-tl-sg108e", "vendor": "TP-Link", "name": "x", "kind": "switch",
            "groups": [{"id": "lan", "type": "rj45", "count": 1}]}  # fmt: skip
    assert client.put("/api/models/tplink-tl-sg108e", json=body).status_code == 403
    assert client.delete("/api/models/tplink-tl-sg108e").status_code == 403
