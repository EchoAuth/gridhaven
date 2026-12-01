"""Pure parsers for DHCP lease files: dnsmasq, ISC dhcpd and CSV."""

import csv
import io
import re
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime

from gridhaven.ipam.calc import normalize_ip, normalize_mac


@dataclass(frozen=True)
class ParsedLease:
    ip: str
    mac: str
    hostname: str
    expires_at: datetime | None
    line: int


@dataclass
class ParseResult:
    leases: list[ParsedLease] = field(default_factory=list)
    errors: list[tuple[int, str]] = field(default_factory=list)


def _lease(
    result: ParseResult, line: int, ip: str, mac: str, hostname: str, expires: datetime | None
) -> None:
    norm_ip = normalize_ip(ip)
    if norm_ip is None:
        result.errors.append((line, f"invalid IP address {ip!r}"))
        return
    norm_mac = normalize_mac(mac)
    if norm_mac is None:
        result.errors.append((line, f"invalid MAC address {mac!r}"))
        return
    result.leases.append(ParsedLease(norm_ip, norm_mac, hostname, expires, line))


def parse_dnsmasq(content: str) -> ParseResult:
    """`<epoch> <mac> <ip> <hostname|*> <client-id>`; epoch 0 never expires."""
    result = ParseResult()
    for number, raw in enumerate(content.splitlines(), start=1):
        text = raw.strip()
        if not text or text.startswith("#"):
            continue
        parts = text.split()
        if len(parts) < 4:
            result.errors.append((number, "expected: <epoch> <mac> <ip> <hostname> <client-id>"))
            continue
        try:
            epoch = int(parts[0])
            expires = datetime.fromtimestamp(epoch, UTC) if epoch > 0 else None
        except (ValueError, OverflowError, OSError):
            result.errors.append((number, f"invalid expiry {parts[0]!r}"))
            continue
        host = "" if parts[3] == "*" else parts[3]
        _lease(result, number, parts[2], parts[1], host, expires)
    return result


_ISC_BLOCK = re.compile(r"^\s*lease\s+(\S+)\s*\{", re.MULTILINE)
_ISC_MAC = re.compile(r"hardware\s+ethernet\s+([^;\s]+)\s*;")
_ISC_HOST = re.compile(r'client-hostname\s+"([^"]*)"\s*;')
_ISC_ENDS = re.compile(
    r"\bends\s+(?:never|\d+\s+(\d{4})/(\d{2})/(\d{2})\s+(\d{2}):(\d{2}):(\d{2}))\s*;"
)


def parse_isc(content: str) -> ParseResult:
    """dhcpd.leases blocks; `ends` is UTC, `ends never` or a missing `ends` never expires."""
    result = ParseResult()
    for match in _ISC_BLOCK.finditer(content):
        line = content.count("\n", 0, match.start(1)) + 1
        close = content.find("}", match.end())
        if close < 0:
            result.errors.append((line, "lease block is not closed"))
            continue
        body = content[match.end() : close]
        mac = _ISC_MAC.search(body)
        if mac is None:
            result.errors.append((line, "lease has no 'hardware ethernet' line"))
            continue
        host = _ISC_HOST.search(body)
        ends = _ISC_ENDS.search(body)
        expires: datetime | None = None
        if ends is not None and ends.group(1):
            expires = datetime(*(int(g) for g in ends.groups()), tzinfo=UTC)  # type: ignore[arg-type,misc]
        elif ends is None and re.search(r"\bends\b", body):
            result.errors.append((line, "unreadable 'ends' line"))
            continue
        _lease(result, line, match.group(1), mac.group(1), host.group(1) if host else "", expires)
    return result


def _iso(value: str) -> datetime:
    dt = datetime.fromisoformat(value.strip())
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


def parse_csv(content: str) -> ParseResult:
    """Header `ip,mac,hostname[,expires]`; expires is ISO 8601, blank never expires."""
    result = ParseResult()
    reader = csv.reader(io.StringIO(content))
    header: list[str] | None = None
    for row in reader:
        number = reader.line_num
        if not any(cell.strip() for cell in row):
            continue
        if header is None:
            header = [cell.strip().lower() for cell in row]
            if "ip" not in header or "mac" not in header:
                result.errors.append((number, "header must start with ip,mac,hostname"))
                return result
            continue
        cells = {name: row[i].strip() for i, name in enumerate(header) if i < len(row)}
        expires: datetime | None = None
        if cells.get("expires"):
            try:
                expires = _iso(cells["expires"])
            except ValueError:
                result.errors.append((number, f"invalid expiry {cells['expires']!r}"))
                continue
        _lease(
            result,
            number,
            cells.get("ip", ""),
            cells.get("mac", ""),
            cells.get("hostname", ""),
            expires,
        )
    return result


PARSERS: dict[str, Callable[[str], ParseResult]] = {
    "dnsmasq": parse_dnsmasq,
    "isc": parse_isc,
    "csv": parse_csv,
}
