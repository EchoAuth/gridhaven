import pytest
from pydantic import ValidationError

from gridhaven.catalog.loader import BUILTIN_DIR, expand_ports, load_builtin
from gridhaven.catalog.schema import KINDS, ModelDefinition


def model(**over) -> dict:
    base = {
        "slug": "test-model",
        "vendor": "Acme",
        "name": "T1",
        "kind": "switch",
        "height_u": 1,
        "groups": [{"id": "lan", "type": "rj45", "count": 24, "rows": 2, "numbering": "odd_top"}],
    }
    base.update(over)
    return base


def test_builtins_load_and_cover_every_kind() -> None:
    models = load_builtin()
    assert len(models) >= 15
    assert len(models) >= len(list(BUILTIN_DIR.glob("*.yaml")))
    assert {m.kind for m in models.values()} == set(KINDS)
    for m in models.values():
        assert expand_ports(m)


def test_odd_top_expansion() -> None:
    ports = {p.number: p for p in expand_ports(ModelDefinition.model_validate(model()))}
    assert (ports[1].row, ports[1].col) == (0, 0)
    assert (ports[2].row, ports[2].col) == (1, 0)
    assert (ports[3].row, ports[3].col) == (0, 1)
    assert len(ports) == 24


def test_sequential_expansion_and_poe() -> None:
    m = ModelDefinition.model_validate(
        model(groups=[{"id": "a", "type": "rj45", "count": 8, "rows": 2, "poe": "1-2,7"}])
    )
    ports = {p.number: p for p in expand_ports(m)}
    assert (ports[5].row, ports[5].col) == (1, 0)
    assert [n for n, p in ports.items() if p.poe] == [1, 2, 7]


@pytest.mark.parametrize(
    "over",
    [
        {"groups": [{"id": "a", "type": "rj45", "count": 8, "poe": "1-4,3-5"}]},
        {"groups": [{"id": "a", "type": "rj45", "count": 8, "poe": "7-9"}]},
        {
            "groups": [
                {"id": "a", "type": "rj45", "count": 4},
                {"id": "a", "type": "sfp", "count": 2},
            ]
        },
        {"groups": [{"id": "a", "type": "rj45", "count": 0}]},
        {
            "groups": [
                {"id": "a", "type": "rj45", "count": 60},
                {"id": "b", "type": "sfp", "count": 40},
            ]
        },
        {
            "groups": [
                {"id": "a", "type": "rj45", "count": 4},
                {"id": "b", "type": "rj45", "count": 4, "start": 3},
            ]
        },
        {"slug": "Bad Slug"},
        {"slug": "a"},
        {"groups": []},
    ],
)
def test_invalid_models(over: dict) -> None:
    with pytest.raises(ValidationError):
        ModelDefinition.model_validate(model(**over))
