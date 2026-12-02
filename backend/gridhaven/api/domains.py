import ipaddress
import math
from datetime import datetime
from typing import Annotated
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException, Query, Response
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from gridhaven.api.deps import SessionDep, UserDep, get_or_404, unprocessable
from gridhaven.db import utcnow
from gridhaven.exposure.flags import compute_flags, host_under
from gridhaven.exposure.ingress import IngressError as IngressParseError
from gridhaven.exposure.ingress import parse_ingress
from gridhaven.models import Canvas, Check, CheckKind, DnsRecord, Domain, Exposure, Node
from gridhaven.schemas.domains import (
    DnsRecordCreate,
    DnsRecordOut,
    DnsRecordUpdate,
    DomainCreate,
    DomainOut,
    DomainUpdate,
    ExpiryState,
    ExposureCreate,
    ExposureOut,
    ExposureUpdate,
    FromChecksResult,
    IngressError,
    IngressImport,
    IngressResult,
)

router = APIRouter(tags=["domains", "exposure"])

WARNING_DAYS = 30
CRITICAL_DAYS = 7


def _commit(session: SessionDep, message: str) -> None:
    try:
        session.commit()
    except IntegrityError as exc:
        session.rollback()
        raise HTTPException(status_code=409, detail=message) from exc


def _aware(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=utcnow().tzinfo)


def expiry(expires_at: datetime | None, now: datetime) -> tuple[int | None, ExpiryState]:
    if expires_at is None:
        return None, "unknown"
    seconds = (_aware(expires_at) - now).total_seconds()
    days = math.floor(seconds / 86400)
    if seconds < 0:
        return days, "expired"
    if days < CRITICAL_DAYS:
        return days, "critical"
    if days < WARNING_DAYS:
        return days, "warning"
    return days, "ok"


def _check_node(session: SessionDep, node_id: int | None, canvas_id: int) -> Node | None:
    if node_id is None:
        return None
    node = session.get(Node, node_id)
    if node is None or node.canvas_id != canvas_id:
        raise unprocessable(f"node {node_id} does not belong to this canvas")
    return node


# --- domains ---------------------------------------------------------------------------------


def _domain_out(session: SessionDep, domain: Domain) -> DomainOut:
    count = session.scalar(
        select(func.count()).select_from(DnsRecord).where(DnsRecord.domain_id == domain.id)
    )
    days, state = expiry(domain.expires_at, utcnow())
    return DomainOut(
        id=domain.id,
        canvas_id=domain.canvas_id,
        name=domain.name,
        registrar=domain.registrar,
        expires_at=domain.expires_at,
        auto_renew=domain.auto_renew,
        notes=domain.notes,
        days_left=days,
        expiry_state=state,
        record_count=count or 0,
    )


@router.get("/domains", response_model=list[DomainOut])
def list_domains(session: SessionDep, canvas_id: Annotated[int, Query()]) -> list[DomainOut]:
    stmt = select(Domain).where(Domain.canvas_id == canvas_id).order_by(Domain.name)
    return [_domain_out(session, d) for d in session.scalars(stmt)]


@router.post("/domains", response_model=DomainOut, status_code=201)
def create_domain(body: DomainCreate, session: SessionDep, _user: UserDep) -> DomainOut:
    get_or_404(session, Canvas, body.canvas_id)
    domain = Domain(**body.model_dump())
    session.add(domain)
    _commit(session, f"{body.name} already exists on this canvas")
    session.refresh(domain)
    return _domain_out(session, domain)


@router.get("/domains/{domain_id}", response_model=DomainOut)
def get_domain(domain_id: int, session: SessionDep) -> DomainOut:
    return _domain_out(session, get_or_404(session, Domain, domain_id))


@router.patch("/domains/{domain_id}", response_model=DomainOut)
def update_domain(
    domain_id: int, body: DomainUpdate, session: SessionDep, _user: UserDep
) -> DomainOut:
    domain = get_or_404(session, Domain, domain_id)
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(domain, field, value)
    _commit(session, f"{domain.name} already exists on this canvas")
    session.refresh(domain)
    return _domain_out(session, domain)


@router.delete("/domains/{domain_id}", status_code=204)
def delete_domain(domain_id: int, session: SessionDep, _user: UserDep) -> Response:
    session.delete(get_or_404(session, Domain, domain_id))
    session.commit()
    return Response(status_code=204)


# --- DNS records -----------------------------------------------------------------------------


def _node_ips(session: SessionDep, canvas_id: int) -> dict[str, str]:
    stmt = select(Node).where(Node.canvas_id == canvas_id, Node.ip != "")
    out: dict[str, str] = {}
    for node in session.scalars(stmt.order_by(Node.id)):
        out.setdefault(node.ip, node.label)
    return out


def _record_out(
    session: SessionDep, record: DnsRecord, domain: Domain, ips: dict[str, str]
) -> DnsRecordOut:
    label: str | None = None
    if record.node_id is not None:
        node = session.get(Node, record.node_id)
        label = node.label if node else None
    elif record.type in ("A", "AAAA"):
        label = ips.get(record.value)
    fqdn = domain.name if record.name == "@" else f"{record.name}.{domain.name}"
    return DnsRecordOut(
        id=record.id,
        domain_id=record.domain_id,
        name=record.name,
        fqdn=fqdn,
        type=record.type,
        value=record.value,
        ttl=record.ttl,
        proxied=record.proxied,
        node_id=record.node_id,
        node_label=label,
        notes=record.notes,
    )


def _validate_value(kind: str, value: str) -> None:
    try:
        if kind == "A":
            ipaddress.IPv4Address(value)
        elif kind == "AAAA":
            ipaddress.IPv6Address(value)
    except ValueError as exc:
        family = "IPv4" if kind == "A" else "IPv6"
        raise unprocessable(f"{kind} record value {value!r} is not an {family} address") from exc


def _records(session: SessionDep, domain: Domain) -> list[DnsRecordOut]:
    ips = _node_ips(session, domain.canvas_id)
    stmt = select(DnsRecord).where(DnsRecord.domain_id == domain.id)
    rows = sorted(session.scalars(stmt), key=lambda r: (r.name != "@", r.name, r.type, r.id))
    return [_record_out(session, r, domain, ips) for r in rows]


@router.get("/domains/{domain_id}/records", response_model=list[DnsRecordOut])
def list_records(domain_id: int, session: SessionDep) -> list[DnsRecordOut]:
    return _records(session, get_or_404(session, Domain, domain_id))


@router.post("/domains/{domain_id}/records", response_model=DnsRecordOut, status_code=201)
def create_record(
    domain_id: int, body: DnsRecordCreate, session: SessionDep, _user: UserDep
) -> DnsRecordOut:
    domain = get_or_404(session, Domain, domain_id)
    _validate_value(body.type, body.value)
    _check_node(session, body.node_id, domain.canvas_id)
    record = DnsRecord(domain_id=domain.id, **body.model_dump())
    session.add(record)
    session.commit()
    session.refresh(record)
    return _record_out(session, record, domain, _node_ips(session, domain.canvas_id))


@router.patch("/dns-records/{record_id}", response_model=DnsRecordOut)
def update_record(
    record_id: int, body: DnsRecordUpdate, session: SessionDep, _user: UserDep
) -> DnsRecordOut:
    record = get_or_404(session, DnsRecord, record_id)
    domain = get_or_404(session, Domain, record.domain_id)
    changes = body.model_dump(exclude_unset=True)
    _validate_value(changes.get("type", record.type), changes.get("value", record.value))
    _check_node(session, changes.get("node_id"), domain.canvas_id)
    for field, value in changes.items():
        setattr(record, field, value)
    session.commit()
    session.refresh(record)
    return _record_out(session, record, domain, _node_ips(session, domain.canvas_id))


@router.delete("/dns-records/{record_id}", status_code=204)
def delete_record(record_id: int, session: SessionDep, _user: UserDep) -> Response:
    session.delete(get_or_404(session, DnsRecord, record_id))
    session.commit()
    return Response(status_code=204)


# --- exposures -------------------------------------------------------------------------------


class _Context:
    """Domain names and node labels of one canvas, loaded once per request."""

    def __init__(self, session: SessionDep, canvas_id: int) -> None:
        stmt = select(Domain.name).where(Domain.canvas_id == canvas_id)
        self.domains = list(session.scalars(stmt))
        nodes = session.scalars(select(Node).where(Node.canvas_id == canvas_id))
        self.labels = {n.id: n.label for n in nodes}


def _exposure_out(row: Exposure, ctx: _Context) -> ExposureOut:
    flags = compute_flags(
        kind=row.kind,
        hostname=row.hostname,
        external_port=row.external_port,
        internal_port=row.internal_port,
        node_id=row.node_id,
        intended=row.intended,
        domains=ctx.domains,
    )
    return ExposureOut(
        id=row.id or 0,
        canvas_id=row.canvas_id,
        kind=row.kind,  # type: ignore[arg-type]
        hostname=row.hostname,
        external_port=row.external_port,
        protocol=row.protocol,  # type: ignore[arg-type]
        node_id=row.node_id,
        node_label=ctx.labels.get(row.node_id) if row.node_id is not None else None,
        internal_port=row.internal_port,
        intended=row.intended,
        source=row.source,  # type: ignore[arg-type]
        notes=row.notes or "",
        last_seen_at=row.last_seen_at,
        flags=flags,
        flagged=bool(flags),
    )


def _validate_exposure(session: SessionDep, canvas_id: int, data: dict) -> None:  # type: ignore[type-arg]
    for field in ("external_port", "internal_port"):
        port = data.get(field)
        if port is not None and not 1 <= port <= 65535:
            raise unprocessable(f"{field} must be between 1 and 65535")
    if data["kind"] == "tunnel" and not data.get("hostname"):
        raise unprocessable("a tunnel exposure needs a hostname")
    if data["kind"] == "port_forward" and data.get("external_port") is None:
        raise unprocessable("a port forward needs an external_port")
    _check_node(session, data.get("node_id"), canvas_id)


@router.get("/exposures", response_model=list[ExposureOut])
def list_exposures(
    session: SessionDep, canvas_id: Annotated[int, Query()], unintended_only: bool = False
) -> list[ExposureOut]:
    stmt = select(Exposure).where(Exposure.canvas_id == canvas_id)
    if unintended_only:
        stmt = stmt.where(Exposure.intended.is_(False))
    rows = sorted(
        session.scalars(stmt),
        key=lambda r: (r.kind, r.hostname, r.external_port or 0, r.id),
    )
    ctx = _Context(session, canvas_id)
    return [_exposure_out(r, ctx) for r in rows]


@router.post("/exposures", response_model=ExposureOut, status_code=201)
def create_exposure(body: ExposureCreate, session: SessionDep, _user: UserDep) -> ExposureOut:
    get_or_404(session, Canvas, body.canvas_id)
    data = body.model_dump()
    _validate_exposure(session, body.canvas_id, data)
    row = Exposure(**data)
    session.add(row)
    session.commit()
    session.refresh(row)
    return _exposure_out(row, _Context(session, row.canvas_id))


@router.post("/exposures/ingress-import", response_model=IngressResult)
def import_ingress(body: IngressImport, session: SessionDep, _user: UserDep) -> IngressResult:
    get_or_404(session, Canvas, body.canvas_id)
    try:
        parsed = parse_ingress(body.content)
    except IngressParseError as exc:
        raise unprocessable(str(exc)) from exc
    nodes = list(session.scalars(select(Node).where(Node.canvas_id == body.canvas_id)))
    by_ip = {n.ip: n.id for n in reversed(nodes) if n.ip}
    by_name: dict[str, int] = {}
    for n in reversed(nodes):
        by_name[n.label.lower()] = n.id
        if n.hostname:
            by_name[n.hostname.lower()] = n.id
    existing = {
        r.hostname: r
        for r in session.scalars(
            select(Exposure).where(Exposure.canvas_id == body.canvas_id, Exposure.kind == "tunnel")
        )
    }
    now = utcnow()
    created = unchanged = 0
    rows: list[Exposure] = []
    for entry in parsed.entries:
        row = existing.get(entry.hostname)
        if row is None:
            row = Exposure(
                canvas_id=body.canvas_id,
                kind="tunnel",
                hostname=entry.hostname,
                protocol=entry.protocol,
                node_id=by_ip.get(entry.host) or by_name.get(entry.host),
                internal_port=entry.port,
                intended=False,
                source="tunnel_ingress",
                last_seen_at=now,
            )
            existing[entry.hostname] = row
            created += 1
            if not body.dry_run:
                session.add(row)
        else:
            unchanged += 1
        rows.append(row)
    if body.dry_run:
        session.rollback()
    else:
        session.commit()
    ctx = _Context(session, body.canvas_id)
    return IngressResult(
        created=created,
        unchanged=unchanged,
        errors=[IngressError(index=i, message=m) for i, m in parsed.errors],
        exposures=[_exposure_out(r, ctx) for r in rows],
    )


@router.post("/exposures/from-checks", response_model=FromChecksResult)
def exposures_from_checks(
    session: SessionDep, _user: UserDep, canvas_id: Annotated[int, Query()]
) -> FromChecksResult:
    get_or_404(session, Canvas, canvas_id)
    ctx = _Context(session, canvas_id)
    known = {
        (r.hostname, r.external_port)
        for r in session.scalars(
            select(Exposure).where(Exposure.canvas_id == canvas_id, Exposure.source == "check")
        )
    }
    stmt = (
        select(Check)
        .join(Node, Check.node_id == Node.id)
        .where(Node.canvas_id == canvas_id, Check.kind == CheckKind.http)
        .order_by(Check.id)
    )
    now = utcnow()
    rows: list[Exposure] = []
    for check in session.scalars(stmt):
        try:
            parts = urlsplit(check.target)
            port = parts.port
        except ValueError:
            continue
        host = (parts.hostname or "").lower().rstrip(".")
        if parts.scheme not in ("http", "https") or not host:
            continue
        if not any(host_under(host, d) for d in ctx.domains):
            continue
        port = port if port is not None else (443 if parts.scheme == "https" else 80)
        if (host, port) in known:
            continue
        known.add((host, port))
        row = Exposure(
            canvas_id=canvas_id,
            kind="other",
            hostname=host,
            external_port=port,
            protocol=parts.scheme,
            node_id=check.node_id,
            intended=False,
            source="check",
            last_seen_at=now,
        )
        session.add(row)
        rows.append(row)
    session.commit()
    return FromChecksResult(created=len(rows), exposures=[_exposure_out(r, ctx) for r in rows])


@router.patch("/exposures/{exposure_id}", response_model=ExposureOut)
def update_exposure(
    exposure_id: int, body: ExposureUpdate, session: SessionDep, _user: UserDep
) -> ExposureOut:
    row = get_or_404(session, Exposure, exposure_id)
    changes = body.model_dump(exclude_unset=True)
    merged = {
        f: getattr(row, f)
        for f in ("kind", "hostname", "external_port", "internal_port", "node_id")
    } | changes
    _validate_exposure(session, row.canvas_id, merged)
    for field, value in changes.items():
        setattr(row, field, value)
    session.commit()
    session.refresh(row)
    return _exposure_out(row, _Context(session, row.canvas_id))


@router.delete("/exposures/{exposure_id}", status_code=204)
def delete_exposure(exposure_id: int, session: SessionDep, _user: UserDep) -> Response:
    session.delete(get_or_404(session, Exposure, exposure_id))
    session.commit()
    return Response(status_code=204)
