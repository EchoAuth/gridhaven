"""Host discovery: nmap when available, a pure-Python TCP probe otherwise."""

import asyncio
import ipaddress
import socket
import xml.etree.ElementTree as ET
from collections.abc import Callable
from dataclasses import dataclass, field

from gridhaven.models.canvas import NodeType

DEFAULT_PORTS = [22, 80, 443, 445, 3389, 8006, 8080]


@dataclass
class HostHit:
    ip: str
    hostname: str = ""
    mac: str = ""
    vendor: str = ""
    open_ports: list[int] = field(default_factory=list)


def expand_cidr(cidr: str, max_hosts: int) -> list[str]:
    try:
        net = ipaddress.ip_network(cidr.strip(), strict=False)
    except ValueError as exc:
        raise ValueError(f"invalid CIDR: {cidr!r}") from exc
    if not isinstance(net, ipaddress.IPv4Network):
        raise ValueError("only IPv4 networks can be scanned")
    if net.num_addresses > max_hosts:
        raise ValueError(f"{net} has {net.num_addresses} addresses; the limit is {max_hosts}")
    return [str(ip) for ip in net.hosts()]


def suggest_type(hit: HostHit) -> NodeType:
    ports = set(hit.open_ports)
    if 8006 in ports:
        return NodeType.server
    if 53 in ports:
        return NodeType.router
    if ports & {445, 139, 2049}:
        return NodeType.nas
    if 1883 in ports:
        return NodeType.iot
    if ports and ports <= {80, 443}:
        return NodeType.service
    return NodeType.server


def parse_nmap_xml(xml_text: str) -> list[HostHit]:
    hits: list[HostHit] = []
    root = ET.fromstring(xml_text)  # noqa: S314 - output of our own nmap invocation
    for host in root.iter("host"):
        status = host.find("status")
        if status is not None and status.get("state") != "up":
            continue
        hit = HostHit(ip="")
        for addr in host.findall("address"):
            kind = addr.get("addrtype")
            if kind == "ipv4":
                hit.ip = addr.get("addr", "")
            elif kind == "mac":
                hit.mac = addr.get("addr", "").upper()
                hit.vendor = addr.get("vendor", "")
        if not hit.ip:
            continue
        name = host.find("hostnames/hostname")
        if name is not None:
            hit.hostname = name.get("name", "")
        for port in host.findall("ports/port"):
            state = port.find("state")
            if port.get("protocol") == "tcp" and state is not None and state.get("state") == "open":
                hit.open_ports.append(int(port.get("portid", "0")))
        hit.open_ports.sort()
        hits.append(hit)
    return hits


def nmap_args(cidr: str, ports: list[int]) -> list[str]:
    # nmap rejects -p together with -sn, so ping-only is used only without ports.
    args = ["nmap"]
    if ports:
        args += ["-p", ",".join(str(p) for p in ports)]
    else:
        args.append("-sn")
    return [*args, "-oX", "-", cidr]


async def scan_nmap(cidr: str, ports: list[int]) -> list[HostHit]:
    args = nmap_args(cidr, ports)
    proc = await asyncio.create_subprocess_exec(
        *args, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE
    )
    try:
        out, err = await proc.communicate()
    except asyncio.CancelledError:
        proc.kill()
        await proc.wait()
        raise
    if proc.returncode != 0:
        raise RuntimeError(f"nmap exited {proc.returncode}: {err.decode(errors='replace')[:300]}")
    return parse_nmap_xml(out.decode(errors="replace"))


async def _probe_port(ip: str, port: int, timeout: float) -> bool | None:
    """True: open. False: refused (host alive, port closed). None: no answer."""
    try:
        _, writer = await asyncio.wait_for(asyncio.open_connection(ip, port), timeout)
    except ConnectionRefusedError:
        return False
    except (TimeoutError, OSError):
        return None
    writer.close()
    try:
        await writer.wait_closed()
    except OSError:
        pass
    return True


async def _reverse_dns(ip: str) -> str:
    loop = asyncio.get_running_loop()
    try:
        name, _, _ = await asyncio.wait_for(
            loop.run_in_executor(None, socket.gethostbyaddr, ip), timeout=2.0
        )
    except (OSError, TimeoutError):
        return ""
    return name


async def scan_python(
    hosts: list[str],
    ports: list[int] | None = None,
    concurrency: int = 64,
    timeout: float = 0.6,
    on_progress: Callable[[float], None] | None = None,
) -> list[HostHit]:
    ports = ports or DEFAULT_PORTS
    sem = asyncio.Semaphore(concurrency)
    total = len(hosts)
    done = 0
    hits: list[HostHit] = []

    async def one(ip: str) -> None:
        nonlocal done
        try:
            async with sem:
                results = await asyncio.gather(*(_probe_port(ip, p, timeout) for p in ports))
            if any(r is not None for r in results):
                hit = HostHit(
                    ip=ip, open_ports=sorted(p for p, r in zip(ports, results, strict=True) if r)
                )
                hit.hostname = await _reverse_dns(ip)
                hits.append(hit)
        finally:
            done += 1
            if on_progress is not None:
                on_progress(done / total)

    await asyncio.gather(*(one(ip) for ip in hosts))
    if not hosts and on_progress is not None:
        on_progress(1.0)
    hits.sort(key=lambda h: ipaddress.ip_address(h.ip))
    return hits
