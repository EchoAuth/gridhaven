from functools import lru_cache
from pathlib import Path

import yaml

from gridhaven.catalog.schema import ExpandedPort, ModelDefinition, parse_poe

BUILTIN_DIR = Path(__file__).parent / "builtin"


@lru_cache
def load_builtin() -> dict[str, ModelDefinition]:
    """Load and validate every built-in model once; a bad file fails loudly."""
    models: dict[str, ModelDefinition] = {}
    for path in sorted(BUILTIN_DIR.glob("*.yaml")):
        model = ModelDefinition.model_validate(yaml.safe_load(path.read_text()))
        if model.slug != path.stem:
            raise ValueError(f"{path.name}: slug {model.slug!r} must match the filename")
        if model.slug in models:
            raise ValueError(f"duplicate built-in slug {model.slug!r}")
        models[model.slug] = model
    return models


def is_builtin(slug: str) -> bool:
    return slug in load_builtin()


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
