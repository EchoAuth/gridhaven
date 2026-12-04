"""Installed-hardware writes shared by the PUT endpoint and the auto-fill sources."""

from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from gridhaven.models import NodeNic, NodeSpec, NodeStorage, SpecSource

SCALAR_FIELDS = (
    "cpu_model",
    "cpu_cores",
    "cpu_threads",
    "ram_installed_gb",
    "ram_slots_total",
    "ram_slots_free",
)


def apply_specs(
    session: Session,
    node_id: int,
    fields: dict[str, Any] | None,
    storage: list[dict[str, Any]] | None,
    nics: list[dict[str, Any]] | None,
    source: SpecSource,
) -> NodeSpec:
    """Write scalar fields and replace this source's storage and NIC rows.

    Manual writes set or clear (None) a field. Other sources only fill: a None is ignored and a
    field whose current source is manual is never overwritten. `storage`/`nics` of None are left
    alone; a list replaces only the rows that carry the same source. Does not commit.
    """
    spec = session.get(NodeSpec, node_id)
    if spec is None:
        spec = NodeSpec(node_id=node_id, sources_json={})
        session.add(spec)
    sources = dict(spec.sources_json or {})
    for name, value in (fields or {}).items():
        if name not in SCALAR_FIELDS:
            continue
        if source is SpecSource.manual:
            setattr(spec, name, value)
            if value is None:
                sources.pop(name, None)
            else:
                sources[name] = source.value
        elif value is not None and sources.get(name) != SpecSource.manual.value:
            setattr(spec, name, value)
            sources[name] = source.value
    spec.sources_json = sources
    session.flush()
    if storage is not None:
        for row in session.scalars(
            select(NodeStorage).where(NodeStorage.node_id == node_id, NodeStorage.source == source)
        ):
            session.delete(row)
        session.add_all(NodeStorage(node_id=node_id, source=source.value, **s) for s in storage)
    if nics is not None:
        for row in session.scalars(
            select(NodeNic).where(NodeNic.node_id == node_id, NodeNic.source == source)
        ):
            session.delete(row)
        session.add_all(NodeNic(node_id=node_id, source=source.value, **n) for n in nics)
    session.flush()
    return spec
