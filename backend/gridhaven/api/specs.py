import csv
import io
from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter
from fastapi.responses import Response
from sqlalchemy import select

from gridhaven.alerts.rules import node_tags
from gridhaven.api.deps import SessionDep, UserDep, get_or_404, unprocessable
from gridhaven.models import Node, NodeNic, NodeSpec, NodeStorage, NodeType, SpecSource
from gridhaven.schemas import (
    HardwareOut,
    HardwareRow,
    HardwareTotals,
    NicOut,
    NodeSpecOut,
    NodeSpecUpdate,
    StorageOut,
)
from gridhaven.schemas.specs import check_consistent
from gridhaven.specs import SCALAR_FIELDS, apply_specs

node_router = APIRouter(prefix="/nodes/{node_id}/specs", tags=["hardware"])
router = APIRouter(prefix="/hardware", tags=["hardware"])

HOST_TYPES = (NodeType.server, NodeType.nas)


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


def _read(session: SessionDep, node: Node) -> NodeSpecOut:
    spec = session.get(NodeSpec, node.id)
    storage = session.scalars(
        select(NodeStorage).where(NodeStorage.node_id == node.id).order_by(NodeStorage.id)
    )
    nics = session.scalars(select(NodeNic).where(NodeNic.node_id == node.id).order_by(NodeNic.id))
    scalars = {f: getattr(spec, f) for f in SCALAR_FIELDS} if spec else {}
    sources = {
        k: v for k, v in (spec.sources_json if spec else {}).items() if scalars.get(k) is not None
    }
    return NodeSpecOut(
        node_id=node.id,
        model_slug=node.model_slug,
        sources=sources,
        storage=[StorageOut.model_validate(s, from_attributes=True) for s in storage],
        nics=[NicOut.model_validate(n, from_attributes=True) for n in nics],
        updated_at=_aware(spec.updated_at) if spec else None,
        **scalars,
    )


@node_router.get("", response_model=NodeSpecOut)
def get_specs(node_id: int, session: SessionDep) -> NodeSpecOut:
    return _read(session, get_or_404(session, Node, node_id))


@node_router.put("", response_model=NodeSpecOut)
def put_specs(
    node_id: int, body: NodeSpecUpdate, session: SessionDep, _user: UserDep
) -> NodeSpecOut:
    node = get_or_404(session, Node, node_id)
    fields = {k: getattr(body, k) for k in SCALAR_FIELDS if k in body.model_fields_set}
    current = session.get(NodeSpec, node_id)
    merged = {f: getattr(current, f, None) if current else None for f in SCALAR_FIELDS}
    merged.update(fields)
    try:
        check_consistent(
            merged["cpu_cores"],
            merged["cpu_threads"],
            merged["ram_slots_total"],
            merged["ram_slots_free"],
        )
    except ValueError as exc:
        raise unprocessable(str(exc)) from exc
    storage = (
        [s.model_dump() for s in body.storage]
        if "storage" in body.model_fields_set and body.storage is not None
        else None
    )
    nics = (
        [n.model_dump() for n in body.nics]
        if "nics" in body.model_fields_set and body.nics is not None
        else None
    )
    apply_specs(session, node_id, fields, storage, nics, SpecSource.manual)
    session.commit()
    return _read(session, node)


SortKey = Literal["name", "cores", "ram", "storage"]


def _collect(
    session: SessionDep, zone_id: int | None, tag: str | None, sort: SortKey, dir_: str
) -> HardwareOut:
    specs = {s.node_id: s for s in session.scalars(select(NodeSpec))}
    storage: dict[int, list[float]] = {}
    for sto in session.scalars(select(NodeStorage)):
        storage.setdefault(sto.node_id, []).append(sto.size_gb)
    nic_counts: dict[int, int] = {}
    for nic in session.scalars(select(NodeNic)):
        nic_counts[nic.node_id] = nic_counts.get(nic.node_id, 0) + 1

    has_data = set(specs) | set(storage) | set(nic_counts)
    stmt = select(Node).where(Node.type.in_(HOST_TYPES) | Node.id.in_(has_data))
    if zone_id is not None:
        stmt = stmt.where(Node.zone_id == zone_id)
    wanted = tag.strip().lower() if tag else None
    rows: list[HardwareRow] = []
    totals = HardwareTotals()
    for node in session.scalars(stmt):
        if wanted and wanted not in node_tags(node):
            continue
        spec = specs.get(node.id)
        sizes = storage.get(node.id, [])
        rows.append(
            HardwareRow(
                node_id=node.id,
                name=node.label,
                canvas_id=node.canvas_id,
                zone_id=node.zone_id,
                model_slug=node.model_slug,
                cpu_model=spec.cpu_model if spec else None,
                cpu_cores=spec.cpu_cores if spec else None,
                cpu_threads=spec.cpu_threads if spec else None,
                ram_installed_gb=spec.ram_installed_gb if spec else None,
                ram_slots_free=spec.ram_slots_free if spec else None,
                storage_gb=sum(sizes),
                storage_count=len(sizes),
                nic_count=nic_counts.get(node.id, 0),
            )
        )
        totals.devices += 1
        if node.id in has_data:
            totals.with_specs += 1
            totals.cores += spec.cpu_cores or 0 if spec else 0
            totals.threads += spec.cpu_threads or 0 if spec else 0
            totals.ram_gb += spec.ram_installed_gb or 0 if spec else 0
            totals.storage_gb += sum(sizes)

    def key(r: HardwareRow):  # type: ignore[no-untyped-def]
        value = {
            "name": r.name.lower(),
            "cores": r.cpu_cores,
            "ram": r.ram_installed_gb,
            "storage": r.storage_gb or None,
        }[sort]
        return (value is None, value if value is not None else 0, r.name.lower(), r.node_id)

    rows.sort(key=key)
    if dir_ == "desc":
        present = [r for r in rows if key(r)[0] is False]
        missing = [r for r in rows if key(r)[0] is True]
        rows = present[::-1] + missing
    return HardwareOut(totals=totals, rows=rows)


@router.get("", response_model=HardwareOut)
def hardware(
    session: SessionDep,
    zone_id: int | None = None,
    tag: str | None = None,
    sort: SortKey = "name",
    dir: Literal["asc", "desc"] = "asc",  # noqa: A002
) -> HardwareOut:
    return _collect(session, zone_id, tag, sort, dir)


csv_router = APIRouter(tags=["hardware"])


@csv_router.get("/hardware.csv")
def hardware_csv(
    session: SessionDep,
    zone_id: int | None = None,
    tag: str | None = None,
    sort: SortKey = "name",
    dir: Literal["asc", "desc"] = "asc",  # noqa: A002
) -> Response:
    out = _collect(session, zone_id, tag, sort, dir)
    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator="\n")
    names = list(HardwareRow.model_fields)
    writer.writerow(names)
    for row in out.rows:
        data = row.model_dump()
        writer.writerow(["" if data[n] is None else data[n] for n in names])
    return Response(
        buf.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="hardware.csv"'},
    )
