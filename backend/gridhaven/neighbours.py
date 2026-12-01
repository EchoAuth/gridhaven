"""Resolve LLDP/CDP/MAC/ARP neighbour data to a node on the same canvas."""

import re
from typing import Protocol

from sqlalchemy import select
from sqlalchemy.orm import Session

from gridhaven.catalog.loader import expand_ports
from gridhaven.models import Node

_HEX = re.compile(r"[0-9a-f]{12}")


class _Item(Protocol):
    chassis_id: str | None
    port_id: str | None
    name: str | None
    ip: str | None
    macs: list[str] | None


def normalize_mac(value: str | None) -> str:
    """Lowercase colon form, or "" when the input is not a 48-bit MAC."""
    if not value:
        return ""
    hexed = re.sub(r"[:\-.\s]", "", value.strip().lower())
    if not _HEX.fullmatch(hexed):
        return ""
    return ":".join(hexed[i : i + 2] for i in range(0, 12, 2))


def _names(value: str | None) -> set[str]:
    v = (value or "").strip().lower()
    if not v:
        return set()
    return {v, v.split(".", 1)[0]}


def _peer_port_key(session: Session, peer: Node, port_id: str | None) -> str | None:
    wanted = (port_id or "").strip().lower()
    if not wanted or peer.model_slug is None:
        return None
    from gridhaven.api.ports import _model_for  # local: api imports this module

    model = _model_for(session, peer.model_slug)
    if model is None:
        return None
    ports = expand_ports(model)
    for p in ports:
        if f"{p.group}:{p.number}".lower() == wanted:
            return f"{p.group}:{p.number}"
    for p in ports:
        if p.label.lower() == wanted:
            return f"{p.group}:{p.number}"
    return None


def resolve(session: Session, node: Node, item: _Item) -> tuple[int | None, str | None]:
    peers = [
        n
        for n in session.scalars(
            select(Node)
            .where(Node.canvas_id == node.canvas_id, Node.id != node.id)
            .order_by(Node.id)
        )
    ]
    chassis = normalize_mac(item.chassis_id)
    macs = {m for m in (normalize_mac(m) for m in item.macs or []) if m}
    ip = (item.ip or "").strip()
    names = _names(item.name)

    def first(pred) -> Node | None:  # type: ignore[no-untyped-def]
        return next((n for n in peers if pred(n)), None)

    peer = (
        (chassis and first(lambda n: normalize_mac(n.mac) == chassis))
        or (macs and first(lambda n: normalize_mac(n.mac) in macs))
        or (ip and first(lambda n: n.ip == ip))
        or (names and first(lambda n: bool(names & (_names(n.hostname) | _names(n.label)))))
        or None
    )
    if peer is None:
        return None, None
    return peer.id, _peer_port_key(session, peer, item.port_id)
