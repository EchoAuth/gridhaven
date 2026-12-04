import pytest
from fastapi.testclient import TestClient

from gridhaven.catalog import loader

LENOVO = [
    "lenovo-m700-tiny", "lenovo-m900-tiny", "lenovo-m710q", "lenovo-m910q", "lenovo-m910x",
    "lenovo-m715q", "lenovo-m720q", "lenovo-m920q", "lenovo-m920x",
]  # fmt: skip
DELL = [
    f"dell-optiplex-{n}-micro"
    for n in (3050, 5050, 7050, 3060, 5060, 7060, 3070, 5070, 7070,
              3080, 5080, 7080, 3090, 5090, 7090, 7010, 7020)
]  # fmt: skip
ALL = LENOVO + DELL


def test_seed_count() -> None:
    assert len(ALL) == 26 and len(set(ALL)) == 26


@pytest.mark.parametrize("slug", ALL)
def test_seed_model(slug: str) -> None:
    model = loader.load_builtin()[slug]
    specs = model.specs
    assert specs is not None and specs.family
    assert specs.form_factor == ("tiny" if slug in LENOVO else "micro")
    assert model.kind == "mini_pc"
    assert specs.cpu_options and specs.ram and specs.ram.max_gb
    assert len(specs.nics) >= 1
    assert specs.source and specs.source.startswith(
        ("https://psref.lenovo.com/", "https://www.dell.com/")
    )
    if specs.verified:
        assert specs.source
    lan = next(g for g in model.groups if g.id == "lan")
    assert lan.count == sum(n.count for n in specs.nics)


def test_api_lists_seed(client: TestClient) -> None:
    items = {i["slug"]: i for i in client.get("/api/models").json()}
    for slug in ALL:
        item = items[slug]
        assert item["builtin"] is True and item["family"]
        assert item["form_factor"] in ("tiny", "micro") and item["ram_max_gb"]


def test_seed_read_only(client: TestClient) -> None:
    body = {"slug": "lenovo-m920q", "vendor": "Lenovo", "name": "x", "kind": "mini_pc",
            "groups": [{"id": "lan", "type": "rj45", "count": 1}]}  # fmt: skip
    assert client.put("/api/models/lenovo-m920q", json=body).status_code == 403
    assert client.delete("/api/models/lenovo-m920q").status_code == 403
