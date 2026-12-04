import pytest
from fastapi.testclient import TestClient

from gridhaven.catalog import loader

ALL = [
    "intel-nuc7i5bnh",
    "intel-nuc7i7bnh",
    "intel-nuc8i5beh",
    "intel-nuc8i7beh",
    "intel-nuc10i5fnh",
    "intel-nuc10i7fnh",
    "intel-nuc11pahi5",
    "intel-nuc11tnhi5",
    "intel-nuc12wshi5",
    "intel-nuc13anhi5",
]
# 2.5G is unconfirmed for every kit, so none is listed at 2500 yet.
FAST: list[str] = []


def test_nuc_count() -> None:
    assert len(ALL) == 10 and len(set(ALL)) == 10
    assert "intel-nuc" not in ALL


@pytest.mark.parametrize("slug", ALL)
def test_nuc_model(slug: str) -> None:
    model = loader.load_builtin()[slug]
    specs = model.specs
    assert specs is not None
    assert model.kind == "mini_pc"
    assert specs.form_factor == "mini"
    assert specs.family == "NUC"
    assert len(specs.cpu_options) == 1
    assert specs.ram and specs.ram.max_gb
    assert specs.storage and specs.storage.bays_25 == 1
    assert specs.source and specs.source.startswith("https://www.intel.com/")
    lan = next(g for g in model.groups if g.id == "lan")
    assert lan.count == sum(n.count for n in specs.nics) == 1
    assert lan.speed_mbps == max(n.speed_mbps for n in specs.nics)


def test_old_builtin_kept() -> None:
    assert "intel-nuc" in loader.load_builtin()


def test_api_lists_nuc(client: TestClient) -> None:
    items = {i["slug"]: i for i in client.get("/api/models").json()}
    for slug in ALL:
        item = items[slug]
        assert item["builtin"] is True
        assert item["form_factor"] == "mini"
        assert item["family"] == "NUC"


def test_nuc_read_only(client: TestClient) -> None:
    slug = "intel-nuc11tnhi5"
    body = {"slug": slug, "vendor": "Intel", "name": "x", "kind": "mini_pc",
            "groups": [{"id": "lan", "type": "rj45", "count": 1}]}  # fmt: skip
    assert client.put(f"/api/models/{slug}", json=body).status_code == 403
    assert client.delete(f"/api/models/{slug}").status_code == 403


def _slugs(client: TestClient, **params: object) -> set[str]:
    res = client.get("/api/models", params=params)
    assert res.status_code == 200
    return {i["slug"] for i in res.json()}


def test_nuc_vendor_filter(client: TestClient) -> None:
    assert set(ALL) <= _slugs(client, vendor="Intel")


def test_nuc_nic_filter(client: TestClient) -> None:
    got = _slugs(client, nic_min_mbps=2500)
    assert set(FAST) <= got
    assert "intel-nuc7i5bnh" not in got


def test_nuc_bay_filter(client: TestClient) -> None:
    assert set(ALL) <= _slugs(client, bay_25="true")
