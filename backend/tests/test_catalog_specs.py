from pathlib import Path

import pytest
import yaml
from alembic import command
from pydantic import ValidationError
from sqlalchemy import create_engine, inspect

from gridhaven import cli
from gridhaven.catalog import loader
from gridhaven.catalog.schema import ModelDefinition
from gridhaven.migrate import alembic_config

BASE = {
    "slug": "box-one",
    "vendor": "Acme",
    "name": "Box",
    "kind": "mini_pc",
    "groups": [{"id": "lan", "type": "rj45", "count": 1}],
}


def make(specs: dict | None = None) -> ModelDefinition:
    data = dict(BASE)
    if specs is not None:
        data["specs"] = specs
    return ModelDefinition.model_validate(data)


def test_no_specs_validates() -> None:
    assert make().specs is None


def test_full_specs_validate() -> None:
    m = make(
        {
            "family": "Tiny",
            "form_factor": "tiny",
            "release_year": 2021,
            "cpu_options": [
                {"name": "i5", "cores": 4, "threads": 8, "base_ghz": 2, "boost_ghz": 4}
            ],
            "ram": {"type": "DDR4", "slots": 2, "max_gb": 64},
            "nics": [{"count": 1, "speed_mbps": 1000}],
            "source": "https://example.com/spec",
            "verified": True,
        }
    )
    assert m.specs and m.specs.verified


@pytest.mark.parametrize(
    "specs, text",
    [
        ({"verified": True}, "verified specs need a source URL"),
        ({"source": "http://example.com"}, "https"),
        ({"cpu_options": [{"name": "x", "cores": 8, "threads": 4}]}, "threads"),
        ({"cpu_options": [{"name": "x", "base_ghz": 3, "boost_ghz": 2}]}, "boost"),
        ({"bogus": 1}, "bogus"),
        ({"form_factor": "cube"}, "form_factor"),
    ],
)
def test_invalid_specs(specs: dict, text: str) -> None:
    with pytest.raises(ValidationError, match=text):
        make(specs)


def write_family(path: Path, slugs: list[str]) -> None:
    path.write_text(
        yaml.safe_dump(
            {
                "vendor": "Lenovo",
                "family": "ThinkCentre Tiny",
                "models": [
                    {
                        "slug": s,
                        "name": s,
                        "kind": "mini_pc",
                        "groups": [{"id": "lan", "type": "rj45", "count": 1}],
                    }
                    for s in slugs
                ],
            }
        )
    )


def test_family_loader(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    write_family(tmp_path / "lenovo-tiny.yaml", ["tiny-m70q", "tiny-m90q"])
    monkeypatch.setattr(loader, "FAMILY_DIR", tmp_path)
    loader.load_builtin.cache_clear()
    try:
        models = loader.load_builtin()
        assert models["tiny-m70q"].vendor == "Lenovo"
        assert models["tiny-m90q"].specs.family == "ThinkCentre Tiny"
    finally:
        loader.load_builtin.cache_clear()


def test_family_duplicate_slug_raises(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    write_family(tmp_path / "a.yaml", ["same-slug"])
    write_family(tmp_path / "b.yaml", ["same-slug"])
    monkeypatch.setattr(loader, "FAMILY_DIR", tmp_path)
    loader.load_builtin.cache_clear()
    try:
        with pytest.raises(ValueError, match="duplicate"):
            loader.load_builtin()
    finally:
        loader.load_builtin.cache_clear()


def test_family_duplicate_with_builtin_raises(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    write_family(tmp_path / "a.yaml", ["generic-1u-server"])
    monkeypatch.setattr(loader, "FAMILY_DIR", tmp_path)
    loader.load_builtin.cache_clear()
    try:
        with pytest.raises(ValueError, match="duplicate"):
            loader.load_builtin()
    finally:
        loader.load_builtin.cache_clear()


def test_catalog_lint_repo_ok(capsys: pytest.CaptureFixture[str]) -> None:
    assert cli.main(["catalog-lint"]) == 0
    assert "models OK" in capsys.readouterr().out


def test_catalog_lint_bad_file(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    bad = tmp_path / "bad-box.yaml"
    data = {**BASE, "slug": "bad-box", "specs": {"verified": True}}
    bad.write_text(yaml.safe_dump(data))
    assert cli.main(["catalog-lint", str(bad)]) == 1
    out = capsys.readouterr().out
    assert "bad-box.yaml" in out and "verified specs need a source URL" in out


def test_catalog_lint_family_file(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    f = tmp_path / "fam.yaml"
    write_family(f, ["fam-a"])
    assert cli.main(["catalog-lint", str(f)]) == 0
    assert "1 models OK" in capsys.readouterr().out


def test_migration_0027_round_trip(tmp_path: Path) -> None:
    url = f"sqlite:///{tmp_path / 'm.db'}"
    cfg = alembic_config(url)
    command.upgrade(cfg, "0027")
    engine = create_engine(url)
    assert "specs_json" in {c["name"] for c in inspect(engine).get_columns("device_models")}
    command.downgrade(cfg, "0026")
    assert "specs_json" not in {c["name"] for c in inspect(engine).get_columns("device_models")}
    engine.dispose()
