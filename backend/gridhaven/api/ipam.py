import ipaddress
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Response
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from gridhaven.api.deps import SessionDep, UserDep, get_or_404, unprocessable
from gridhaven.db import utcnow
from gridhaven.ipam import calc
from gridhaven.ipam.leases import PARSERS
from gridhaven.models import Canvas, IpLease, Node, Subnet, Vlan
from gridhaven.schemas.ipam import (
    AddressOut,
    ConflictOut,
    LeaseImport,
    LeaseImportError,
    LeaseImportResult,
    LeaseOut,
    SubnetCreate,
    SubnetOut,
    SubnetUpdate,
    VlanCreate,
    VlanOut,
    VlanUpdate,
)

router = APIRouter(tags=["ip"])


def _conflict(message: str) -> HTTPException:
    return HTTPException(status_code=409, detail=message)


def _commit(session: SessionDep, message: str) -> None:
    try:
        session.commit()
    except IntegrityError as exc:
        session.rollback()
        raise _conflict(message) from exc


# --- VLANs -----------------------------------------------------------------------------------


def _vlan_out(session: SessionDep, vlan: Vlan) -> VlanOut:
    count = session.scalar(
        select(func.count()).select_from(Subnet).where(Subnet.vlan_id == vlan.id)
    )
    return VlanOut(
        id=vlan.id,
        canvas_id=vlan.canvas_id,
        vid=vlan.vid,
        name=vlan.name,
        notes=vlan.notes,
        subnet_count=count or 0,
    )


@router.get("/vlans", response_model=list[VlanOut])
def list_vlans(session: SessionDep, canvas_id: Annotated[int, Query()]) -> list[VlanOut]:
    stmt = select(Vlan).where(Vlan.canvas_id == canvas_id).order_by(Vlan.vid)
    return [_vlan_out(session, v) for v in session.scalars(stmt)]


@router.post("/vlans", response_model=VlanOut, status_code=201)
def create_vlan(body: VlanCreate, session: SessionDep, _user: UserDep) -> VlanOut:
    get_or_404(session, Canvas, body.canvas_id)
    vlan = Vlan(**body.model_dump())
    session.add(vlan)
    _commit(session, f"VLAN {body.vid} already exists on this canvas")
    session.refresh(vlan)
    return _vlan_out(session, vlan)


@router.patch("/vlans/{vlan_id}", response_model=VlanOut)
def update_vlan(vlan_id: int, body: VlanUpdate, session: SessionDep, _user: UserDep) -> VlanOut:
    vlan = get_or_404(session, Vlan, vlan_id)
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(vlan, field, value)
    _commit(session, f"VLAN {vlan.vid} already exists on this canvas")
    session.refresh(vlan)
    return _vlan_out(session, vlan)


@router.delete("/vlans/{vlan_id}", status_code=204)
def delete_vlan(vlan_id: int, session: SessionDep, _user: UserDep) -> Response:
    vlan = get_or_404(session, Vlan, vlan_id)
    for subnet in session.scalars(select(Subnet).where(Subnet.vlan_id == vlan.id)):
        subnet.vlan_id = None
    session.delete(vlan)
    session.commit()
    return Response(status_code=204)


# --- shared address data ---------------------------------------------------------------------


class _Data:
    """Nodes, leases and conflicts of one canvas, loaded once per request."""

    def __init__(self, session: SessionDep, canvas_id: int) -> None:
        self.now = utcnow()
        self.nodes = [
            calc.NodeAddr(n.id, n.label, n.type.value, n.ip, n.mac)
            for n in session.scalars(select(Node).where(Node.canvas_id == canvas_id))
            if n.ip
        ]
        self.leases = [
            calc.LeaseAddr(x.ip, x.mac, x.hostname, x.expires_at, x.source)
            for x in session.scalars(select(IpLease).where(IpLease.canvas_id == canvas_id))
        ]
        self.conflicts = calc.find_conflicts(self.nodes, self.leases, self.now)


def _net(subnet: Subnet) -> calc.IPNetwork:
    net = calc.parse_network(subnet.cidr)
    assert net is not None
    return net


def _subnet_out(session: SessionDep, subnet: Subnet, data: _Data) -> SubnetOut:
    net = _net(subnet)
    size = calc.subnet_size(net)
    used = len(calc.used_ips(net, data.nodes, data.leases, data.now))
    vlan = session.get(Vlan, subnet.vlan_id) if subnet.vlan_id is not None else None
    return SubnetOut(
        id=subnet.id,
        canvas_id=subnet.canvas_id,
        cidr=subnet.cidr,
        name=subnet.name,
        vlan_id=subnet.vlan_id,
        vlan_vid=vlan.vid if vlan else None,
        gateway=subnet.gateway,
        dhcp_start=subnet.dhcp_start,
        dhcp_end=subnet.dhcp_end,
        notes=subnet.notes,
        size=size,
        used=used,
        free=max(size - used, 0),
        utilisation=calc.utilisation(used, size),
        conflict_count=len(calc.conflicts_in(net, data.conflicts)),
    )


def _bound(
    net: calc.IPNetwork, label: str, value: str
) -> ipaddress.IPv4Address | ipaddress.IPv6Address | None:
    if not value:
        return None
    ip = calc.parse_ip(value)
    if ip is None:
        raise unprocessable(f"{label} {value!r} is not an IP address")
    if ip not in net:
        raise unprocessable(f"{label} {value} is outside {net}")
    return ip


def _validate(
    session: SessionDep,
    canvas_id: int,
    cidr: str,
    vlan_id: int | None,
    gateway: str,
    dhcp_start: str,
    dhcp_end: str,
    skip_id: int | None,
) -> None:
    net = calc.parse_network(cidr)
    if net is None:
        raise unprocessable(f"{cidr!r} is not a valid CIDR network")
    others = session.scalars(select(Subnet).where(Subnet.canvas_id == canvas_id))
    for other in others:
        if other.id == skip_id:
            continue
        if other.cidr == str(net):
            raise _conflict(f"{net} already exists on this canvas")
    for other in session.scalars(select(Subnet).where(Subnet.canvas_id == canvas_id)):
        if other.id != skip_id and net.overlaps(_net(other)):  # type: ignore[arg-type]
            raise unprocessable(f"{net} overlaps {other.cidr}")
    if vlan_id is not None:
        vlan = session.get(Vlan, vlan_id)
        if vlan is None or vlan.canvas_id != canvas_id:
            raise unprocessable(f"VLAN {vlan_id} does not belong to this canvas")
    _bound(net, "gateway", gateway)
    start = _bound(net, "dhcp_start", dhcp_start)
    end = _bound(net, "dhcp_end", dhcp_end)
    if start is not None and end is not None and start > end:  # type: ignore[operator]
        raise unprocessable("dhcp_start must not be after dhcp_end")


@router.get("/subnets", response_model=list[SubnetOut])
def list_subnets(session: SessionDep, canvas_id: Annotated[int, Query()]) -> list[SubnetOut]:
    subnets = list(session.scalars(select(Subnet).where(Subnet.canvas_id == canvas_id)))
    subnets.sort(key=lambda s: (_net(s).version, int(_net(s).network_address), s.id))
    data = _Data(session, canvas_id)
    return [_subnet_out(session, s, data) for s in subnets]


@router.post("/subnets", response_model=SubnetOut, status_code=201)
def create_subnet(body: SubnetCreate, session: SessionDep, _user: UserDep) -> SubnetOut:
    get_or_404(session, Canvas, body.canvas_id)
    _validate(
        session,
        body.canvas_id,
        body.cidr,
        body.vlan_id,
        body.gateway,
        body.dhcp_start,
        body.dhcp_end,
        None,
    )
    subnet = Subnet(**body.model_dump())
    session.add(subnet)
    _commit(session, f"{body.cidr} already exists on this canvas")
    session.refresh(subnet)
    return _subnet_out(session, subnet, _Data(session, subnet.canvas_id))


@router.get("/subnets/{subnet_id}", response_model=SubnetOut)
def get_subnet(subnet_id: int, session: SessionDep) -> SubnetOut:
    subnet = get_or_404(session, Subnet, subnet_id)
    return _subnet_out(session, subnet, _Data(session, subnet.canvas_id))


@router.patch("/subnets/{subnet_id}", response_model=SubnetOut)
def update_subnet(
    subnet_id: int, body: SubnetUpdate, session: SessionDep, _user: UserDep
) -> SubnetOut:
    subnet = get_or_404(session, Subnet, subnet_id)
    changes = body.model_dump(exclude_unset=True)
    merged = {
        "cidr": subnet.cidr,
        "vlan_id": subnet.vlan_id,
        "gateway": subnet.gateway,
        "dhcp_start": subnet.dhcp_start,
        "dhcp_end": subnet.dhcp_end,
    } | {
        k: v
        for k, v in changes.items()
        if k in ("cidr", "vlan_id", "gateway", "dhcp_start", "dhcp_end")
    }
    _validate(session, subnet.canvas_id, skip_id=subnet.id, **merged)
    for field, value in changes.items():
        setattr(subnet, field, value)
    _commit(session, f"{subnet.cidr} already exists on this canvas")
    session.refresh(subnet)
    return _subnet_out(session, subnet, _Data(session, subnet.canvas_id))


@router.delete("/subnets/{subnet_id}", status_code=204)
def delete_subnet(subnet_id: int, session: SessionDep, _user: UserDep) -> Response:
    session.delete(get_or_404(session, Subnet, subnet_id))
    session.commit()
    return Response(status_code=204)


@router.get("/subnets/{subnet_id}/addresses", response_model=list[AddressOut])
def list_addresses(subnet_id: int, session: SessionDep) -> list[AddressOut]:
    subnet = get_or_404(session, Subnet, subnet_id)
    data = _Data(session, subnet.canvas_id)
    net = _net(subnet)
    rows = calc.address_view(
        net,
        data.nodes,
        data.leases,
        gateway=subnet.gateway,
        dhcp_start=subnet.dhcp_start,
        dhcp_end=subnet.dhcp_end,
        conflicts=calc.conflicts_in(net, data.conflicts),
        now=data.now,
    )
    return [AddressOut(**vars(r)) for r in rows]


# --- conflicts and leases --------------------------------------------------------------------


@router.get("/ip/conflicts", response_model=list[ConflictOut])
def list_conflicts(session: SessionDep, canvas_id: Annotated[int, Query()]) -> list[ConflictOut]:
    return [ConflictOut(**vars(c)) for c in _Data(session, canvas_id).conflicts]  # type: ignore[arg-type]


def _lease_out(row: IpLease) -> LeaseOut:
    return LeaseOut(
        id=row.id or 0,
        canvas_id=row.canvas_id,
        ip=row.ip,
        mac=row.mac,
        hostname=row.hostname,
        expires_at=row.expires_at,
        source=row.source,
        imported_at=row.imported_at,
    )


@router.get("/ip/leases", response_model=list[LeaseOut])
def list_leases(
    session: SessionDep, canvas_id: Annotated[int, Query()], subnet_id: int | None = None
) -> list[LeaseOut]:
    rows = list(session.scalars(select(IpLease).where(IpLease.canvas_id == canvas_id)))
    if subnet_id is not None:
        subnet = get_or_404(session, Subnet, subnet_id)
        if subnet.canvas_id != canvas_id:
            raise unprocessable("subnet belongs to a different canvas")
        net = _net(subnet)
        rows = [r for r in rows if (ip := calc.parse_ip(r.ip)) is not None and ip in net]
    rows.sort(key=lambda r: (calc.parse_ip(r.ip) is None, int(calc.parse_ip(r.ip) or 0), r.mac))  # type: ignore[arg-type]
    return [_lease_out(r) for r in rows]


@router.delete("/ip/leases/{lease_id}", status_code=204)
def delete_lease(lease_id: int, session: SessionDep, _user: UserDep) -> Response:
    session.delete(get_or_404(session, IpLease, lease_id))
    session.commit()
    return Response(status_code=204)


def _same_time(a: datetime | None, b: datetime | None) -> bool:
    if a is None or b is None:
        return a is b
    return calc.aware(a) == calc.aware(b)


@router.post("/ip/leases/import", response_model=LeaseImportResult)
def import_leases(body: LeaseImport, session: SessionDep, _user: UserDep) -> LeaseImportResult:
    get_or_404(session, Canvas, body.canvas_id)
    parsed = PARSERS[body.format](body.content)
    latest = {(p.ip, p.mac): p for p in parsed.leases}  # a later line replaces an earlier one
    existing = {
        (r.ip, r.mac): r
        for r in session.scalars(select(IpLease).where(IpLease.canvas_id == body.canvas_id))
    }
    now = utcnow()
    created = updated = unchanged = 0
    rows: list[IpLease] = []
    for key, p in latest.items():
        row = existing.get(key)
        if row is None:
            row = IpLease(
                canvas_id=body.canvas_id,
                ip=p.ip,
                mac=p.mac,
                hostname=p.hostname,
                expires_at=p.expires_at,
                source="dhcp",
                imported_at=now,
            )
            created += 1
            if not body.dry_run:
                session.add(row)
        elif row.hostname == p.hostname and _same_time(row.expires_at, p.expires_at):
            unchanged += 1
        else:
            updated += 1
            if not body.dry_run:
                row.hostname = p.hostname
                row.expires_at = p.expires_at
                row.imported_at = now
        rows.append(row)
    if body.dry_run:
        session.rollback()
    else:
        session.commit()
    return LeaseImportResult(
        created=created,
        updated=updated,
        unchanged=unchanged,
        errors=[LeaseImportError(line=n, message=m) for n, m in sorted(parsed.errors)],
        leases=[_lease_out(r) for r in rows],
    )
