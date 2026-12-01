"""Pure address arithmetic for subnets: sizes, used counts, address view and conflicts."""

import ipaddress
import re
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime

IPAddress = ipaddress.IPv4Address | ipaddress.IPv6Address
IPNetwork = ipaddress.IPv4Network | ipaddress.IPv6Network

IPV6_SIZE_CAP = 2**32
SERVICE_TYPE = "service"
_MAC_RE = re.compile(r"^[0-9a-f]{12}$")


def parse_ip(value: str) -> IPAddress | None:
    try:
        return ipaddress.ip_address(value.strip())
    except ValueError:
        return None


def normalize_ip(value: str) -> str | None:
    ip = parse_ip(value)
    return str(ip) if ip is not None else None


def normalize_mac(value: str) -> str | None:
    """Lowercase colon form (aa:bb:cc:dd:ee:ff), or None when not a 48-bit MAC."""
    digits = re.sub(r"[:\-.\s]", "", value).lower()
    if not _MAC_RE.match(digits):
        return None
    return ":".join(digits[i : i + 2] for i in range(0, 12, 2))


def parse_network(cidr: str) -> IPNetwork | None:
    try:
        return ipaddress.ip_network(cidr.strip(), strict=False)
    except ValueError:
        return None


def aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


def subnet_size(net: IPNetwork) -> int:
    """Usable host addresses; IPv6 is capped for display."""
    if net.version == 6:
        return min(net.num_addresses, IPV6_SIZE_CAP)
    if net.prefixlen <= 30:
        return net.num_addresses - 2
    return net.num_addresses


@dataclass(frozen=True)
class NodeAddr:
    id: int
    label: str
    type: str
    ip: str
    mac: str = ""


@dataclass(frozen=True)
class LeaseAddr:
    ip: str
    mac: str
    hostname: str = ""
    expires_at: datetime | None = None
    source: str = "dhcp"


@dataclass(frozen=True)
class Conflict:
    ip: str
    kind: str
    node_ids: list[int] = field(default_factory=list)
    macs: list[str] = field(default_factory=list)
    detail: str = ""


@dataclass(frozen=True)
class AddressRow:
    ip: str
    node_id: int | None
    node_label: str | None
    node_type: str | None
    mac: str | None
    lease_hostname: str | None
    lease_expires_at: datetime | None
    lease_source: str | None
    in_dhcp_range: bool
    is_gateway: bool
    conflict: bool


def lease_active(lease: LeaseAddr, now: datetime) -> bool:
    return lease.expires_at is None or aware(lease.expires_at) > now


def _held_nodes(nodes: Iterable[NodeAddr]) -> dict[str, list[NodeAddr]]:
    by_ip: dict[str, list[NodeAddr]] = {}
    for n in nodes:
        ip = normalize_ip(n.ip) if n.ip else None
        if ip is not None:
            by_ip.setdefault(ip, []).append(n)
    return by_ip


def _active_leases(leases: Iterable[LeaseAddr], now: datetime) -> dict[str, list[LeaseAddr]]:
    by_ip: dict[str, list[LeaseAddr]] = {}
    for lease in leases:
        ip = normalize_ip(lease.ip)
        if ip is not None and lease_active(lease, now):
            by_ip.setdefault(ip, []).append(lease)
    return by_ip


def used_ips(
    net: IPNetwork, nodes: Iterable[NodeAddr], leases: Iterable[LeaseAddr], now: datetime
) -> set[str]:
    """Distinct IPs inside net held by a node or an unexpired lease."""
    held = set(_held_nodes(nodes)) | set(_active_leases(leases, now))
    return {ip for ip in held if ipaddress.ip_address(ip) in net}


def utilisation(used: int, size: int) -> float:
    return min(used / size, 1.0) if size > 0 else 0.0


def find_conflicts(
    nodes: Sequence[NodeAddr], leases: Sequence[LeaseAddr], now: datetime
) -> list[Conflict]:
    """Duplicate node IPs, lease MACs that disagree with a node, and doubly leased IPs.

    Service nodes inherit their host's IP, so they never take part in a conflict.
    """
    real = [n for n in nodes if n.type != SERVICE_TYPE]
    node_by_ip = _held_nodes(real)
    lease_by_ip = _active_leases(leases, now)
    out: list[Conflict] = []

    for ip, holders in node_by_ip.items():
        if len(holders) > 1:
            labels = ", ".join(h.label for h in holders)
            out.append(
                Conflict(
                    ip=ip,
                    kind="duplicate_node_ip",
                    node_ids=[h.id for h in holders],
                    macs=[m for h in holders if (m := normalize_mac(h.mac))],
                    detail=f"{ip} is set on {labels}",
                )
            )

    for ip, held in lease_by_ip.items():
        macs = sorted({normalize_mac(lease.mac) or lease.mac for lease in held})
        if len(macs) > 1:
            out.append(
                Conflict(
                    ip=ip,
                    kind="lease_duplicate_ip",
                    macs=macs,
                    detail=f"{ip} is leased to {len(macs)} different MACs",
                )
            )
        for holder in node_by_ip.get(ip, []):
            node_mac = normalize_mac(holder.mac) if holder.mac else None
            if node_mac is None:
                continue
            others = [m for m in macs if m != node_mac]
            if others:
                out.append(
                    Conflict(
                        ip=ip,
                        kind="lease_mac_mismatch",
                        node_ids=[holder.id],
                        macs=[node_mac, *others],
                        detail=f"{holder.label} has MAC {node_mac} but {ip} is leased to "
                        + ", ".join(others),
                    )
                )

    out.sort(key=lambda c: (ipaddress.ip_address(c.ip), c.kind))
    return out


def conflicts_in(net: IPNetwork, conflicts: Iterable[Conflict]) -> list[Conflict]:
    return [c for c in conflicts if ipaddress.ip_address(c.ip) in net]


def address_view(
    net: IPNetwork,
    nodes: Sequence[NodeAddr],
    leases: Sequence[LeaseAddr],
    *,
    gateway: str = "",
    dhcp_start: str = "",
    dhcp_end: str = "",
    conflicts: Sequence[Conflict] = (),
    now: datetime,
) -> list[AddressRow]:
    """One row per used address in net, plus the gateway, sorted by address."""
    node_by_ip = _held_nodes(nodes)
    lease_by_ip = _active_leases(leases, now)
    gw = normalize_ip(gateway) if gateway else None
    start = parse_ip(dhcp_start) if dhcp_start else None
    end = parse_ip(dhcp_end) if dhcp_end else None
    bad = {c.ip for c in conflicts}

    ips = used_ips(net, nodes, leases, now)
    if gw is not None and ipaddress.ip_address(gw) in net:
        ips.add(gw)

    rows: list[AddressRow] = []
    for ip in sorted(ips, key=ipaddress.ip_address):
        holders = node_by_ip.get(ip, [])
        holder = next(
            (h for h in holders if h.type != SERVICE_TYPE), holders[0] if holders else None
        )
        held = lease_by_ip.get(ip, [])
        holder_mac = normalize_mac(holder.mac) if holder and holder.mac else None
        lease = next((x for x in held if normalize_mac(x.mac) == holder_mac), None)
        lease = lease or (held[0] if held else None)
        addr = ipaddress.ip_address(ip)
        rows.append(
            AddressRow(
                ip=ip,
                node_id=holder.id if holder else None,
                node_label=holder.label if holder else None,
                node_type=holder.type if holder else None,
                mac=holder_mac or (normalize_mac(lease.mac) if lease else None),
                lease_hostname=(lease.hostname or None) if lease else None,
                lease_expires_at=lease.expires_at if lease else None,
                lease_source=lease.source if lease else None,
                in_dhcp_range=start is not None and end is not None and start <= addr <= end,
                is_gateway=ip == gw,
                conflict=ip in bad,
            )
        )
    return rows
