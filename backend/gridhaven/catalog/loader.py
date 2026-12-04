from functools import lru_cache
from pathlib import Path

import yaml

from gridhaven.catalog.schema import ExpandedPort, ModelDefinition, ModelSpecs, parse_poe

BUILTIN_DIR = Path(__file__).parent / "builtin"
FAMILY_DIR = Path(__file__).parent / "models"


def parse_builtin_file(path: Path) -> ModelDefinition:
    model = ModelDefinition.model_validate(yaml.safe_load(path.read_text()))
    if model.slug != path.stem:
        raise ValueError(f"{path.name}: slug {model.slug!r} must match the filename")
    return model


def parse_family_file(path: Path) -> list[ModelDefinition]:
    """Parse a multi-model family file; each model gets the file's vendor and family."""
    data = yaml.safe_load(path.read_text())
    if not isinstance(data, dict):
        raise ValueError(f"{path.name}: must be a mapping with vendor, family and models")
    unknown = set(data) - {"vendor", "family", "models"}
    if unknown:
        raise ValueError(f"{path.name}: unknown keys {sorted(unknown)}")
    vendor, family, items = data.get("vendor"), data.get("family"), data.get("models")
    if not vendor or not isinstance(items, list) or not items:
        raise ValueError(f"{path.name}: needs vendor and a non-empty models list")
    out: list[ModelDefinition] = []
    for i, item in enumerate(items):
        if not isinstance(item, dict):
            raise ValueError(f"{path.name}: models[{i}] must be a mapping")
        item = {**item, "vendor": vendor}
        if family:
            specs = dict(item.get("specs") or {})
            specs.setdefault("family", family)
            item["specs"] = specs
        try:
            out.append(ModelDefinition.model_validate(item))
        except ValueError as exc:
            raise ValueError(f"{path.name}: models[{i}]: {exc}") from exc
    return out


@lru_cache
def load_builtin() -> dict[str, ModelDefinition]:
    """Load and validate every built-in model once; a bad file fails loudly."""
    models: dict[str, ModelDefinition] = {}

    def add(model: ModelDefinition) -> None:
        if model.slug in models:
            raise ValueError(f"duplicate built-in slug {model.slug!r}")
        models[model.slug] = model

    for path in sorted(BUILTIN_DIR.glob("*.yaml")):
        add(parse_builtin_file(path))
    for path in sorted(FAMILY_DIR.glob("*.yaml")):
        for model in parse_family_file(path):
            add(model)
    return models


def is_builtin(slug: str) -> bool:
    return slug in load_builtin()


def derive_summary(specs: ModelSpecs | None) -> dict:
    """Flat fields for list filters, derived from specs."""
    if specs is None:
        return {
            "family": None,
            "form_factor": None,
            "ram_max_gb": None,
            "has_25_bay": False,
            "max_nic_mbps": None,
        }
    return {
        "family": specs.family,
        "form_factor": specs.form_factor,
        "ram_max_gb": specs.ram.max_gb if specs.ram else None,
        "has_25_bay": bool(specs.storage and (specs.storage.bays_25 or 0) > 0),
        "max_nic_mbps": max((n.speed_mbps for n in specs.nics), default=None),
    }


def port_count(model: ModelDefinition) -> int:
    return sum(g.count for g in model.groups)


def expand_ports(model: ModelDefinition) -> list[ExpandedPort]:
    """Flatten groups into ports with grid positions (row, col) inside their group.

    sequential: numbers run along a row, then the next row.
    odd_top: numbers run down a column (1 top, 2 bottom, 3 top, ...).
    """
    ports: list[ExpandedPort] = []
    for g in model.groups:
        rows = min(g.rows, g.count)
        cols = -(-g.count // rows)
        poe = parse_poe(g.poe, g.start, g.count)
        for i in range(g.count):
            if g.numbering == "odd_top":
                row, col = i % rows, i // rows
            else:
                row, col = i // cols, i % cols
            number = g.start + i
            ports.append(
                ExpandedPort(
                    number=number,
                    label=str(number),
                    group=g.id,
                    type=g.type,
                    speed_mbps=g.speed_mbps,
                    poe=number in poe,
                    row=row,
                    col=col,
                )
            )
    return ports
