"""Turn MIB walks into per-interface data. Pure: all I/O goes through the client."""

from dataclasses import dataclass, field

from gridhaven.models.port import PortState
from gridhaven.neighbours import normalize_mac
from gridhaven.snmp.client import SnmpClient, SnmpError, SnmpTimeout

IF_NAME = "1.3.6.1.2.1.31.1.1.1.1"
IF_HIGH_SPEED = "1.3.6.1.2.1.31.1.1.1.15"
IF_ALIAS = "1.3.6.1.2.1.31.1.1.1.18"
IF_DESCR = "1.3.6.1.2.1.2.2.1.2"
IF_SPEED = "1.3.6.1.2.1.2.2.1.5"
IF_ADMIN = "1.3.6.1.2.1.2.2.1.7"
IF_OPER = "1.3.6.1.2.1.2.2.1.8"
BRIDGE_PORT_IF = "1.3.6.1.2.1.17.1.4.1.2"
BRIDGE_FDB_PORT = "1.3.6.1.2.1.17.4.3.1.2"
QBRIDGE_FDB_PORT = "1.3.6.1.2.1.17.7.1.2.2.1.2"
LLDP_REM_CHASSIS = "1.0.8802.1.1.2.1.4.1.1.5"
LLDP_REM_PORT = "1.0.8802.1.1.2.1.4.1.1.7"
LLDP_REM_SYSNAME = "1.0.8802.1.1.2.1.4.1.1.9"
LLDP_REM_MAN_ADDR = "1.0.8802.1.1.2.1.4.2.1.3"
PETH_DETECTION = "1.3.6.1.2.1.105.1.1.1.6"
PETH_DELIVERING = 3

# Failing to read these means the device is unreachable or the credentials are wrong.
ESSENTIAL = (IF_NAME, IF_DESCR)


@dataclass
class Neighbour:
    chassis_id: str = ""
    port_id: str = ""
    name: str = ""
    ip: str = ""


@dataclass
class PortData:
    if_index: int
    name: str = ""
    descr: str = ""
    alias: str = ""
    admin: int | None = None
    oper: int | None = None
    speed_mbps: int | None = None
    macs: list[str] = field(default_factory=list)
    neighbours: list[Neighbour] = field(default_factory=list)
    poe_delivering: bool = False

    @property
    def state(self) -> PortState:
        if self.admin == 2:
            return PortState.disabled
        if self.oper == 1:
            return PortState.up
        if self.oper == 2:
            return PortState.down
        return PortState.unknown


@dataclass
class CollectResult:
    ports: dict[int, PortData] = field(default_factory=dict)
    skipped: list[str] = field(default_factory=list)


def _text(value: object) -> str:
    if isinstance(value, bytes):
        return value.decode("utf-8", errors="replace").strip("\x00").strip()
    return "" if value is None else str(value).strip()


def _int(value: object) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    try:
        return int(str(value))
    except ValueError:
        return None


def _id_text(value: object) -> str:
    """A chassis or port id: a 6 byte binary value is a MAC, anything else is text."""
    if isinstance(value, bytes) and len(value) == 6 and not all(32 <= b < 127 for b in value):
        return normalize_mac(value.hex())
    return _text(value)


def _suffix(oid: str, base: str) -> list[int] | None:
    oid = oid.lstrip(".")
    if not oid.startswith(base + "."):
        return None
    try:
        return [int(p) for p in oid[len(base) + 1 :].split(".")]
    except ValueError:
        return None


def _column(rows: list[tuple[str, object]], base: str) -> dict[tuple[int, ...], object]:
    out: dict[tuple[int, ...], object] = {}
    for oid, value in rows:
        idx = _suffix(oid, base)
        if idx:
            out[tuple(idx)] = value
    return out


def _mac_from(octets: list[int]) -> str:
    if len(octets) != 6 or any(not 0 <= o < 256 for o in octets):
        return ""
    return normalize_mac(bytes(octets).hex())


async def _walk(client: SnmpClient, oid: str, skipped: list[str]) -> list[tuple[str, object]]:
    try:
        return await client.walk(oid)
    except SnmpTimeout:
        raise
    except SnmpError:
        if oid in ESSENTIAL:
            raise
        skipped.append(oid)
        return []


async def collect(client: SnmpClient) -> CollectResult:
    """Walk the interface, bridge, LLDP and PoE MIBs. Optional walks that fail are skipped.

    A timeout, or a failure of the interface name walks, propagates: the device is not usable.
    """
    res = CollectResult()
    skipped = res.skipped

    def port(index: int) -> PortData:
        return res.ports.setdefault(index, PortData(if_index=index))

    for idx, v in _column(await _walk(client, IF_NAME, skipped), IF_NAME).items():
        port(idx[0]).name = _text(v)
    for idx, v in _column(await _walk(client, IF_DESCR, skipped), IF_DESCR).items():
        port(idx[0]).descr = _text(v)
    if not res.ports:
        return res

    for idx, v in _column(await _walk(client, IF_ALIAS, skipped), IF_ALIAS).items():
        if idx[0] in res.ports:
            res.ports[idx[0]].alias = _text(v)
    for idx, v in _column(await _walk(client, IF_ADMIN, skipped), IF_ADMIN).items():
        if idx[0] in res.ports:
            res.ports[idx[0]].admin = _int(v)
    for idx, v in _column(await _walk(client, IF_OPER, skipped), IF_OPER).items():
        if idx[0] in res.ports:
            res.ports[idx[0]].oper = _int(v)

    high = _column(await _walk(client, IF_HIGH_SPEED, skipped), IF_HIGH_SPEED)
    low = _column(await _walk(client, IF_SPEED, skipped), IF_SPEED)
    for index, p in res.ports.items():
        mbps = _int(high.get((index,)))
        if not mbps:
            bps = _int(low.get((index,)))
            mbps = bps // 1_000_000 if bps else None
        p.speed_mbps = mbps or None

    _bridge_macs(res, await _bridge_rows(client, skipped))
    await _lldp(client, res, skipped)

    for idx, v in _column(await _walk(client, PETH_DETECTION, skipped), PETH_DETECTION).items():
        # RFC 3621 has no standard ifIndex mapping or per-port watts; group 1 port n is the
        # best vendor-free guess, and it only sets a flag, never a wattage.
        if len(idx) == 2 and idx[0] == 1 and idx[1] in res.ports:
            res.ports[idx[1]].poe_delivering = _int(v) == PETH_DELIVERING
    return res


async def _bridge_rows(
    client: SnmpClient, skipped: list[str]
) -> tuple[dict[int, int], list[tuple[str, int]]]:
    """Return (bridge port -> ifIndex, [(mac, bridge port)])."""
    base = _column(await _walk(client, BRIDGE_PORT_IF, skipped), BRIDGE_PORT_IF)
    bridge_to_if = {k[0]: v for k, v in ((k, _int(v)) for k, v in base.items()) if v is not None}
    fdb: list[tuple[str, int]] = []
    for idx, v in _column(await _walk(client, BRIDGE_FDB_PORT, skipped), BRIDGE_FDB_PORT).items():
        mac, bport = _mac_from(list(idx)), _int(v)
        if mac and bport is not None:
            fdb.append((mac, bport))
    q = _column(await _walk(client, QBRIDGE_FDB_PORT, skipped), QBRIDGE_FDB_PORT)
    for idx, v in q.items():  # index: fdb id, then the 6 MAC octets
        mac, bport = _mac_from(list(idx[1:])), _int(v)
        if mac and bport is not None:
            fdb.append((mac, bport))
    return bridge_to_if, fdb


def _bridge_macs(res: CollectResult, rows: tuple[dict[int, int], list[tuple[str, int]]]) -> None:
    bridge_to_if, fdb = rows
    for mac, bport in fdb:
        # Without a base-port table the bridge port number is commonly the ifIndex itself.
        if_index = bridge_to_if.get(bport, bport)
        p = res.ports.get(if_index)
        if p is not None and mac not in p.macs:
            p.macs.append(mac)


async def _lldp(client: SnmpClient, res: CollectResult, skipped: list[str]) -> None:
    chassis = _column(await _walk(client, LLDP_REM_CHASSIS, skipped), LLDP_REM_CHASSIS)
    if not chassis:
        return
    port_ids = _column(await _walk(client, LLDP_REM_PORT, skipped), LLDP_REM_PORT)
    names = _column(await _walk(client, LLDP_REM_SYSNAME, skipped), LLDP_REM_SYSNAME)
    addrs: dict[tuple[int, ...], str] = {}
    for oid, _ in await _walk(client, LLDP_REM_MAN_ADDR, skipped):
        idx = _suffix(oid, LLDP_REM_MAN_ADDR)
        # timeMark, localPortNum, remIndex, addrSubtype, addrLen, address...
        if idx and len(idx) >= 9 and idx[3] == 1 and idx[4] == 4 and len(idx) == 9:
            addrs.setdefault(tuple(idx[:3]), ".".join(str(o) for o in idx[5:9]))
    # lldpLocPortNum is taken as the ifIndex, which is what switches report in practice.
    for idx in sorted(chassis, key=lambda k: (k[1:], k[0])):
        if len(idx) != 3:
            continue
        p = res.ports.get(idx[1])
        if p is None:
            continue
        p.neighbours.append(
            Neighbour(
                chassis_id=_id_text(chassis[idx]),
                port_id=_id_text(port_ids.get(idx)),
                name=_text(names.get(idx)),
                ip=addrs.get(idx, ""),
            )
        )
