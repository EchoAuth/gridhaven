"""Poll SNMP devices and apply what they report as port observations."""

import asyncio
import json
import logging
from collections.abc import Callable
from contextlib import AbstractContextManager
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from gridhaven.api.ports import _model_for, apply_observations
from gridhaven.catalog.loader import expand_ports
from gridhaven.crypto import CredentialError, decrypt
from gridhaven.models import Node, PortSource, PortState, SnmpConfig
from gridhaven.ports import port_key
from gridhaven.schemas.port import ObservationIn
from gridhaven.schemas.snmp import PollResult, SnmpTestResult
from gridhaven.snmp import client as snmp_client
from gridhaven.snmp.client import ClientConfig, SnmpClient, SnmpError
from gridhaven.snmp.mibs import collect

log = logging.getLogger(__name__)

MAX_CONCURRENT = 4
MAX_UNMATCHED = 200
MAX_MACS = 256
SYS_DESCR = "1.3.6.1.2.1.1.1"
SYS_NAME = "1.3.6.1.2.1.1.5"
IF_INDEX = "1.3.6.1.2.1.2.2.1.1"

SessionFactory = Callable[[], AbstractContextManager[Session]]


class SetupError(Exception):
    """The config cannot be used as stored; the message is safe to show."""


def _aware(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value


def secrets_of(cfg: SnmpConfig) -> dict[str, str]:
    if not cfg.secret_enc:
        return {}
    try:
        data = json.loads(decrypt(cfg.secret_enc))
    except CredentialError as exc:
        raise SetupError("Stored credentials cannot be decrypted; save them again") from exc
    except ValueError as exc:
        raise SetupError("Stored credentials are unreadable; save them again") from exc
    return {str(k): str(v) for k, v in data.items() if v}


def scrub(message: str, secrets: dict[str, str]) -> str:
    for value in secrets.values():
        if value:
            message = message.replace(value, "***")
    return message[:255]


def make(cfg: SnmpConfig, node: Node) -> tuple[SnmpClient, dict[str, str]]:
    host = cfg.host.strip() or (node.ip or "").strip()
    if not host:
        raise SetupError("No host: set one on the SNMP settings or give the node an IP")
    secrets = secrets_of(cfg)
    if not secrets:
        raise SetupError("No credentials saved")
    cc = ClientConfig(
        host=host,
        port=cfg.port,
        version=cfg.version,
        timeout_s=cfg.timeout_s,
        v3_user=cfg.v3_user,
        v3_auth_proto=cfg.v3_auth_proto,
        v3_priv_proto=cfg.v3_priv_proto,
    )
    return snmp_client.client_factory(cc, secrets), secrets


async def poll_node(session: Session, node: Node) -> PollResult:
    cfg = session.scalar(select(SnmpConfig).where(SnmpConfig.node_id == node.id))
    if cfg is None:
        return PollResult(ok=False, error="SNMP is not configured for this node")
    now = datetime.now(UTC)
    secrets: dict[str, str] = {}
    result: PollResult
    try:
        model = _model_for(session, node.model_slug)
        if model is None:
            raise SetupError("Node has no device model")
        client, secrets = make(cfg, node)
        data = await collect(client)
        if not data.ports:
            raise SnmpError("Device returned no interfaces")
        result = _apply(session, node, model, data, now)
    except SetupError as exc:
        result = PollResult(ok=False, error=str(exc))
    except SnmpError as exc:
        result = PollResult(ok=False, error=scrub(str(exc) or "SNMP error", secrets))
    except Exception as exc:  # a bad device reply must never stop the scheduler
        log.warning("snmp poll of node %s failed: %s", node.id, exc.__class__.__name__)
        result = PollResult(ok=False, error=f"Unexpected error: {exc.__class__.__name__}")
    session.rollback()
    cfg = session.scalar(select(SnmpConfig).where(SnmpConfig.node_id == node.id))
    if cfg is not None:
        cfg.last_poll_at = now
        if result.ok:
            cfg.last_ok_at = now
            cfg.last_error = ""
        else:
            cfg.last_error = result.error[:255]
        session.commit()
    return result


def _apply(session: Session, node: Node, model, data, now: datetime) -> PollResult:  # type: ignore[no-untyped-def]
    ports = expand_ports(model)
    by_key = {port_key(p.group, p.number): p for p in ports}
    by_label = {p.label.lower(): p for p in ports}
    by_number: dict[str, list] = {}
    for mp in ports:
        by_number.setdefault(mp.label.lower(), []).append(mp)
    used: set[str] = set()
    matched = []  # (model key, PortData)
    unmatched: list[str] = []
    for p in data.ports.values():
        target = None
        for name in (p.name, p.descr):
            name = name.strip()
            if not name:
                continue
            target = by_key.get(name) or by_label.get(name.lower())
            if target is None and "/" in name:
                # slot/port names such as Gi1/0/3: the last number, if one model port has it
                last = by_number.get(name.rsplit("/", 1)[1].lower(), [])
                target = last[0] if len(last) == 1 else None
            if target is not None:
                break
        key = port_key(target.group, target.number) if target is not None else None
        if key is None or key in used:
            if len(unmatched) < MAX_UNMATCHED:
                unmatched.append(p.name or p.descr or str(p.if_index))
            continue
        used.add(key)
        matched.append((key, p))

    snmp_items = [
        ObservationIn(
            port=key,
            state=p.state,
            speed_mbps=p.speed_mbps,
            description=p.alias[:120] or None,
        )
        for key, p in matched
    ]
    lldp_items = [
        ObservationIn(
            port=key,
            state=PortState.unknown,
            chassis_id=n.chassis_id[:64] or None,
            port_id=n.port_id[:64] or None,
            name=n.name[:255] or None,
            ip=n.ip or None,
            macs=[n.chassis_id] if n.chassis_id.count(":") == 5 else None,
        )
        for key, p in matched
        for n in p.neighbours[:1]
    ]
    mac_items = [
        ObservationIn(port=key, state=PortState.unknown, macs=p.macs[:MAX_MACS])
        for key, p in matched
        if p.macs
    ]
    out = PollResult(ok=True, ports_matched=len(matched), ports_unmatched=unmatched)
    out.snmp = apply_observations(session, node, model, PortSource.snmp, snmp_items, True, now)
    if lldp_items:
        out.lldp = apply_observations(session, node, model, PortSource.lldp, lldp_items, True, now)
    if mac_items:
        out.mac = apply_observations(session, node, model, PortSource.mac, mac_items, True, now)
    return out


async def probe_config(session: Session, node: Node, cfg: SnmpConfig) -> SnmpTestResult:
    """GET sysName and sysDescr and count interfaces. Writes no observations."""
    secrets: dict[str, str] = {}
    try:
        client, secrets = make(cfg, node)
        name = await client.walk(SYS_NAME)
        descr = await client.walk(SYS_DESCR)
        indexes = await client.walk(IF_INDEX)
        if not (name or descr or indexes):
            raise SnmpError("Device answered but returned nothing")
        return SnmpTestResult(
            ok=True,
            sys_name=_text(name),
            sys_descr=_text(descr)[:255],
            interfaces=len(indexes),
        )
    except SetupError as exc:
        return SnmpTestResult(ok=False, error=str(exc))
    except SnmpError as exc:
        return SnmpTestResult(ok=False, error=scrub(str(exc) or "SNMP error", secrets))
    except Exception as exc:
        log.warning("snmp test of node %s failed: %s", node.id, exc.__class__.__name__)
        return SnmpTestResult(ok=False, error=f"Unexpected error: {exc.__class__.__name__}")


def _text(rows: list[tuple[str, object]]) -> str:
    if not rows:
        return ""
    value = rows[0][1]
    if isinstance(value, bytes):
        return value.decode("utf-8", errors="replace").strip("\x00").strip()
    return str(value).strip()


async def poll_due(session_factory: SessionFactory, now: datetime) -> int:
    """Poll enabled configs whose interval has elapsed, at most MAX_CONCURRENT at once."""
    with session_factory() as session:
        due = [
            cfg.node_id
            for cfg in session.scalars(
                select(SnmpConfig).where(SnmpConfig.enabled.is_(True)).order_by(SnmpConfig.id)
            )
            if cfg.last_poll_at is None
            or _aware(cfg.last_poll_at) + timedelta(seconds=cfg.interval_s) <= now
        ]
    if not due:
        return 0
    sem = asyncio.Semaphore(MAX_CONCURRENT)

    async def one(node_id: int) -> None:
        async with sem:
            with session_factory() as session:
                node = session.get(Node, node_id)
                if node is not None:
                    await poll_node(session, node)

    results = await asyncio.gather(*(one(n) for n in due), return_exceptions=True)
    for r in results:
        if isinstance(r, Exception):
            log.warning("snmp poll failed: %s", r.__class__.__name__)
    return len(due)
