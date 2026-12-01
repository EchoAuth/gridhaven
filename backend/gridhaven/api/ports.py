from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, Response
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from gridhaven.api.deps import SessionDep, UserDep, get_or_404, unprocessable
from gridhaven.api.models_catalog import _from_row
from gridhaven.catalog.loader import expand_ports, load_builtin
from gridhaven.catalog.schema import ModelDefinition
from gridhaven.models import Cable, DeviceModel, Node, NodePort, PortSource, PortState
from gridhaven.neighbours import normalize_mac, resolve
from gridhaven.ports import merge_ports, port_key
from gridhaven.schemas import (
    IngestResult,
    NodePorts,
    ObservationBatch,
    ObservationIn,
    PortRow,
    PortUpdate,
)
from gridhaven.schemas.port import Rejected

router = APIRouter(prefix="/nodes/{node_id}/ports", tags=["ports"])


def _model_for(session: Session, slug: str | None) -> ModelDefinition | None:
    if slug is None:
        return None
    built = load_builtin().get(slug)
    if built is not None:
        return built
    row = session.scalar(select(DeviceModel).where(DeviceModel.slug == slug))
    return _from_row(row) if row is not None else None


def _labels(session: Session, rows: list[NodePort]) -> dict[int, str]:
    ids = {r.connected_node_id for r in rows if r.connected_node_id is not None}
    if not ids:
        return {}
    return {n.id: n.label for n in session.scalars(select(Node).where(Node.id.in_(ids)))}


def _cable_rows(session: Session, node: Node) -> list[NodePort]:
    """Transient observations, one per cable end on this node's front side."""
    now = datetime.now(UTC)
    out: list[NodePort] = []
    cables = session.scalars(
        select(Cable).where(or_(Cable.a_node_id == node.id, Cable.b_node_id == node.id))
    )
    for c in cables:
        for mine, other in ((c.a, c.b), (c.b, c.a)):
            if mine[0] != node.id or mine[2] != "front":
                continue
            group, _, num = mine[1].rpartition(":")
            out.append(
                NodePort(
                    node_id=node.id,
                    group_id=group,
                    number=int(num),
                    source=PortSource.cable,
                    state=PortState.up,
                    tagged_vlans=[],
                    description="",
                    mac="",
                    remote_chassis_id="",
                    remote_port_id="",
                    remote_name="",
                    remote_ip="",
                    remote_macs=[],
                    connected_node_id=other[0],
                    connected_port_key=other[1],
                    observed_at=now,
                )
            )
    return out


def _view(session: Session, node: Node, model: ModelDefinition) -> list[PortRow]:
    rows = list(session.scalars(select(NodePort).where(NodePort.node_id == node.id)))
    rows += _cable_rows(session, node)
    return merge_ports(model, rows, _labels(session, rows))


def _manual(session: Session, node_id: int, group: str, number: int) -> NodePort | None:
    return session.scalar(
        select(NodePort).where(
            NodePort.node_id == node_id,
            NodePort.group_id == group,
            NodePort.number == number,
            NodePort.source == PortSource.manual,
        )
    )


@router.get("", response_model=NodePorts)
def list_ports(node_id: int, session: SessionDep) -> NodePorts:
    node = get_or_404(session, Node, node_id)
    model = _model_for(session, node.model_slug)
    ports = _view(session, node, model) if model is not None else []
    return NodePorts(node_id=node.id, model_slug=node.model_slug, ports=ports)


def _check_peer(session: Session, node: Node, data: dict) -> None:
    peer_id = data.get("connected_node_id")
    key = data.get("connected_port_key")
    if peer_id is None:
        if key is not None:
            raise unprocessable("connected_port_key needs connected_node_id")
        return
    if peer_id == node.id:
        raise unprocessable("a port cannot connect to its own node")
    peer = session.get(Node, peer_id)
    if peer is None or peer.canvas_id != node.canvas_id:
        raise unprocessable(f"connected_node_id {peer_id} does not exist on this canvas")
    if key is not None:
        peer_model = _model_for(session, peer.model_slug)
        valid = (
            {port_key(p.group, p.number) for p in expand_ports(peer_model)} if peer_model else set()
        )
        if key not in valid:
            raise unprocessable(f"connected_port_key {key!r} is not a port of the connected node")


def apply_observations(
    session: Session,
    node: Node,
    model: ModelDefinition,
    source: PortSource,
    items: list[ObservationIn],
    replace: bool,
    observed_at: datetime,
) -> IngestResult:
    """Upsert one observation row per item and port; shared by the HTTP route and pollers."""
    ports = expand_ports(model)
    by_key = {port_key(p.group, p.number): p for p in ports}
    by_label = {p.label.lower(): p for p in ports}

    seen: set[tuple[str, int]] = set()
    rejected: list[Rejected] = []
    resolved = 0
    for index, item in enumerate(items):
        port = by_key.get(item.port) or by_label.get(item.port.strip().lower())
        if port is None:
            rejected.append(Rejected(index=index, error=f"port {item.port!r} is not in the model"))
            continue
        seen.add((port.group, port.number))
        row = session.scalar(
            select(NodePort).where(
                NodePort.node_id == node.id,
                NodePort.group_id == port.group,
                NodePort.number == port.number,
                NodePort.source == source,
            )
        )
        if row is None:
            row = NodePort(node_id=node.id, group_id=port.group, number=port.number, source=source)
            session.add(row)
        macs = [m for m in (normalize_mac(m) for m in item.macs or []) if m]
        peer_id, peer_key = resolve(session, node, item)
        row.state = item.state
        row.speed_mbps = item.speed_mbps
        row.poe_watts = item.poe_watts
        row.vlan_id = item.vlan_id
        row.tagged_vlans = []
        row.description = item.description or ""
        row.remote_chassis_id = item.chassis_id or ""
        row.remote_port_id = item.port_id or ""
        row.remote_name = item.name or ""
        row.remote_ip = item.ip or ""
        row.remote_macs = macs
        row.mac = macs[0] if macs else ""
        row.connected_node_id = peer_id
        row.connected_port_key = peer_key
        row.observed_at = observed_at
        if peer_id is not None:
            resolved += 1

    removed = 0
    if replace:
        stale = [
            r
            for r in session.scalars(
                select(NodePort).where(NodePort.node_id == node.id, NodePort.source == source)
            )
            if (r.group_id, r.number) not in seen
        ]
        for r in stale:
            session.delete(r)
        removed = len(stale)
    session.commit()
    return IngestResult(
        accepted=len(items) - len(rejected),
        resolved=resolved,
        unresolved=len(items) - len(rejected) - resolved,
        removed=removed,
        rejected=rejected,
    )


@router.post("/observations", response_model=IngestResult)
def ingest_observations(
    node_id: int, body: ObservationBatch, session: SessionDep, _user: UserDep
) -> IngestResult:
    node = get_or_404(session, Node, node_id)
    if node.model_slug is None:
        raise HTTPException(status_code=409, detail="Node has no device model")
    model = _model_for(session, node.model_slug)
    if model is None:
        raise HTTPException(status_code=409, detail="Node's device model no longer exists")
    return apply_observations(
        session,
        node,
        model,
        PortSource(body.source),
        body.items,
        body.replace,
        body.observed_at or datetime.now(UTC),
    )


@router.put("/{group}/{number}", response_model=PortRow)
def put_port(
    node_id: int, group: str, number: int, body: PortUpdate, session: SessionDep, _user: UserDep
) -> PortRow:
    node = get_or_404(session, Node, node_id)
    if node.model_slug is None:
        raise HTTPException(status_code=409, detail="Node has no device model")
    model = _model_for(session, node.model_slug)
    if model is None:
        raise HTTPException(status_code=409, detail="Node's device model no longer exists")
    port = next((p for p in expand_ports(model) if p.group == group and p.number == number), None)
    if port is None:
        raise HTTPException(status_code=404, detail=f"Port {group}:{number} is not in the model")
    data = body.model_dump(exclude_unset=True)
    if data.get("poe_watts") is not None and not port.poe:
        raise unprocessable(f"port {group}:{number} is not PoE capable")
    _check_peer(session, node, data)

    row = _manual(session, node_id, group, number)
    if row is None:
        row = NodePort(node_id=node_id, group_id=group, number=number, source=PortSource.manual)
        session.add(row)
    if "connected_node_id" in data and "connected_port_key" not in data:
        row.connected_port_key = None
    for key, value in data.items():
        setattr(row, key, value)
    if row.tagged_vlans is None:
        row.tagged_vlans = []
    if row.description is None:
        row.description = ""
    if row.state is None:
        row.state = "unknown"  # type: ignore[assignment]
    if row.connected_node_id is None:
        row.connected_port_key = None
    row.observed_at = datetime.now(UTC)
    session.commit()
    return next(r for r in _view(session, node, model) if r.key == port_key(group, number))


@router.delete("/{group}/{number}", status_code=204)
def delete_port(
    node_id: int, group: str, number: int, session: SessionDep, _user: UserDep
) -> Response:
    get_or_404(session, Node, node_id)
    row = _manual(session, node_id, group, number)
    if row is None:
        raise HTTPException(status_code=404, detail="No manual entry for this port")
    session.delete(row)
    session.commit()
    return Response(status_code=204)
