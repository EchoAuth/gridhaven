from fastapi import APIRouter, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from gridhaven import events_log
from gridhaven.api.deps import SessionDep, get_or_404, unprocessable
from gridhaven.config import get_settings
from gridhaven.db import utcnow
from gridhaven.discovery import jobs, proxmox, scanner
from gridhaven.models import Canvas, DiscoveredHost, Link, Node, ScanJob, Zone
from gridhaven.models.canvas import LinkKind
from gridhaven.models.specs import SpecSource
from gridhaven.schemas import NodeRead
from gridhaven.schemas.discovery import (
    AcceptBody,
    BulkBody,
    BulkResult,
    DiscoveredHostOut,
    ProxmoxImportBody,
    ProxmoxImportResult,
    ScanCreate,
    ScanJobOut,
)
from gridhaven.specs import apply_specs

router = APIRouter(prefix="/discovery", tags=["discovery"])

GRID_COLS, GRID_DX, GRID_DY = 6, 220, 140


@router.post("/scans", response_model=ScanJobOut, status_code=202)
async def create_scan(body: ScanCreate, session: SessionDep) -> ScanJob:
    settings = get_settings()
    try:
        scanner.expand_cidr(body.cidr, settings.scan_max_hosts)
    except ValueError as exc:
        raise unprocessable(str(exc)) from exc
    job = ScanJob(
        cidr=body.cidr.strip(),
        ports=body.ports or list(scanner.DEFAULT_PORTS),
        method=jobs.pick_method(settings),
    )
    session.add(job)
    session.commit()
    jobs.start_job(settings, job.id)
    return job


@router.get("/scans", response_model=list[ScanJobOut])
def list_scans(session: SessionDep) -> list[ScanJob]:
    return list(session.scalars(select(ScanJob).order_by(ScanJob.id.desc())))


@router.get("/scans/{job_id}", response_model=ScanJobOut)
def get_scan(job_id: int, session: SessionDep) -> ScanJob:
    return get_or_404(session, ScanJob, job_id)


@router.post("/scans/{job_id}/cancel", response_model=ScanJobOut)
async def cancel_scan(job_id: int, session: SessionDep) -> ScanJob:
    job = get_or_404(session, ScanJob, job_id)
    if job.status not in ("queued", "running"):
        raise HTTPException(status_code=409, detail=f"scan is already {job.status}")
    job.status, job.finished_at = "cancelled", utcnow()
    session.commit()
    jobs.cancel_job(job_id)
    return job


@router.delete("/scans/{job_id}", status_code=204)
def delete_scan(job_id: int, session: SessionDep) -> Response:
    job = get_or_404(session, ScanJob, job_id)
    if job.status in ("queued", "running"):
        raise HTTPException(status_code=409, detail="cancel the scan before deleting it")
    for host in session.scalars(select(DiscoveredHost).where(DiscoveredHost.job_id == job_id)):
        host.job_id = None
    session.delete(job)
    session.commit()
    return Response(status_code=204)


@router.get("/hosts", response_model=list[DiscoveredHostOut])
def list_hosts(
    session: SessionDep, status: str | None = None, job_id: int | None = None
) -> list[DiscoveredHost]:
    stmt = select(DiscoveredHost)
    if status:
        stmt = stmt.where(DiscoveredHost.status == status)
    if job_id is not None:
        stmt = stmt.where(DiscoveredHost.job_id == job_id)
    return list(session.scalars(stmt.order_by(DiscoveredHost.id)))


def _accept(
    session: Session,
    host: DiscoveredHost,
    canvas_id: int,
    *,
    zone_id: int | None = None,
    type_=None,
    label: str | None = None,
    x: float = 0.0,
    y: float = 0.0,
) -> Node:
    node = Node(
        canvas_id=canvas_id,
        zone_id=zone_id,
        type=type_ or host.suggested_type,
        label=(label or host.hostname or host.ip)[:120],
        hostname=host.hostname,
        ip=host.ip,
        mac=host.mac,
        x=x,
        y=y,
        meta_json={
            "discovery": {
                "open_ports": list(host.open_ports),
                "vendor": host.vendor,
                "source": host.source,
            }
        },
    )
    if host.source == "proxmox" and host.meta_json.get("proxmox"):
        node.meta_json["proxmox"] = dict(host.meta_json["proxmox"])
    session.add(node)
    session.flush()
    events_log.record(session, node, "created", f"via {host.source}")
    host.status = "accepted"
    host.node_id = node.id
    if host.source == "proxmox":
        _link_proxmox(session, host, node)
        specs = (host.meta_json.get("proxmox") or {}).get("specs")
        if specs:
            apply_specs(
                session, node.id, specs["fields"], specs["storage"], None, SpecSource.proxmox
            )
    return node


def _link_proxmox(session: Session, host: DiscoveredHost, node: Node) -> None:
    meta = host.meta_json.get("proxmox") or {}
    key, parent_key = meta.get("key"), meta.get("parent_key")
    if not key:
        return
    pairs: list[tuple[int, int]] = []
    others = session.scalars(
        select(DiscoveredHost).where(
            DiscoveredHost.source == "proxmox",
            DiscoveredHost.status == "accepted",
            DiscoveredHost.node_id.is_not(None),
            DiscoveredHost.id != host.id,
        )
    )
    for other in others:
        other_node = session.get(Node, other.node_id)
        if other_node is None or other_node.canvas_id != node.canvas_id:
            continue
        other_meta = other.meta_json.get("proxmox") or {}
        if parent_key and other_meta.get("key") == parent_key:
            pairs.append((other_node.id, node.id))
        if meta.get("kind") == "node" and other_meta.get("parent_key") == key:
            pairs.append((node.id, other_node.id))
    for source_id, target_id in pairs:
        exists = session.scalar(
            select(Link.id).where(Link.source_id == source_id, Link.target_id == target_id)
        )
        if exists is None:
            session.add(
                Link(
                    canvas_id=node.canvas_id,
                    source_id=source_id,
                    target_id=target_id,
                    kind=LinkKind.virtual,
                )
            )
    session.flush()


@router.post("/hosts/bulk", response_model=BulkResult)
def bulk_hosts(body: BulkBody, session: SessionDep) -> BulkResult:
    ids = list(dict.fromkeys(body.ids))
    hosts = {
        h.id: h for h in session.scalars(select(DiscoveredHost).where(DiscoveredHost.id.in_(ids)))
    }
    pending = [hosts[i] for i in ids if i in hosts and hosts[i].status == "pending"]
    skipped = len(ids) - len(pending)
    if body.action == "ignore":
        for host in pending:
            host.status = "ignored"
        session.commit()
        return BulkResult(accepted=[], ignored=len(pending), skipped=skipped)
    if body.canvas_id is None:
        raise unprocessable("canvas_id is required to accept hosts")
    get_or_404(session, Canvas, body.canvas_id)
    pending.sort(key=lambda h: (h.meta_json.get("proxmox") or {}).get("kind") != "node")
    accepted = [
        _accept(
            session,
            host,
            body.canvas_id,
            x=float((n % GRID_COLS) * GRID_DX),
            y=float((n // GRID_COLS) * GRID_DY),
        ).id
        for n, host in enumerate(pending)
    ]
    session.commit()
    if accepted:
        events_log.notify(body.canvas_id)
    return BulkResult(accepted=accepted, ignored=0, skipped=skipped)


@router.post("/hosts/{host_id}/accept", response_model=NodeRead, status_code=201)
def accept_host(host_id: int, body: AcceptBody, session: SessionDep) -> Node:
    host = get_or_404(session, DiscoveredHost, host_id)
    if host.status != "pending":
        raise HTTPException(status_code=409, detail=f"host is already {host.status}")
    get_or_404(session, Canvas, body.canvas_id)
    if body.zone_id is not None:
        zone = session.get(Zone, body.zone_id)
        if zone is None or zone.canvas_id != body.canvas_id:
            raise unprocessable(f"zone_id {body.zone_id} does not exist on this canvas")
    node = _accept(
        session,
        host,
        body.canvas_id,
        zone_id=body.zone_id,
        type_=body.type,
        label=body.label,
        x=body.x or 0.0,
        y=body.y or 0.0,
    )
    session.commit()
    events_log.notify(body.canvas_id)
    return node


@router.post("/hosts/{host_id}/ignore", response_model=DiscoveredHostOut)
def ignore_host(host_id: int, session: SessionDep) -> DiscoveredHost:
    host = get_or_404(session, DiscoveredHost, host_id)
    if host.status != "pending":
        raise HTTPException(status_code=409, detail=f"host is already {host.status}")
    host.status = "ignored"
    session.commit()
    return host


@router.delete("/hosts/{host_id}", status_code=204)
def delete_host(host_id: int, session: SessionDep) -> Response:
    session.delete(get_or_404(session, DiscoveredHost, host_id))
    session.commit()
    return Response(status_code=204)


@router.post("/proxmox", response_model=ProxmoxImportResult)
async def import_proxmox(body: ProxmoxImportBody, session: SessionDep) -> ProxmoxImportResult:
    try:
        items = await proxmox.fetch_inventory(
            body.base_url,
            body.token_id,
            body.secret.get_secret_value(),
            verify_tls=body.verify_tls,
        )
    except proxmox.ProxmoxError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from None
    created, updated, specs_updated = proxmox.store_items(session, items)
    session.commit()
    kinds = [i.kind for i in items]
    return ProxmoxImportResult(
        created=created,
        updated=updated,
        specs_updated=specs_updated,
        nodes=kinds.count("node"),
        vms=kinds.count("qemu"),
        containers=kinds.count("lxc"),
    )
