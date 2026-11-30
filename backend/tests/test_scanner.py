import asyncio
import shutil

import pytest

from gridhaven.discovery.scanner import (
    HostHit,
    expand_cidr,
    nmap_args,
    parse_nmap_xml,
    scan_nmap,
    scan_python,
    suggest_type,
)
from gridhaven.models import NodeType

NMAP_XML = """<?xml version="1.0"?>
<nmaprun scanner="nmap">
<host><status state="up"/>
<address addr="192.168.1.10" addrtype="ipv4"/>
<address addr="aa:bb:cc:dd:ee:ff" addrtype="mac" vendor="Acme"/>
<hostnames><hostname name="nas.lan" type="PTR"/></hostnames>
<ports><port protocol="tcp" portid="22"><state state="open"/></port>
<port protocol="tcp" portid="80"><state state="closed"/></port></ports>
</host>
<host><status state="up"/><address addr="192.168.1.11" addrtype="ipv4"/></host>
<host><status state="down"/><address addr="192.168.1.12" addrtype="ipv4"/></host>
</nmaprun>"""


def test_expand_cidr() -> None:
    assert expand_cidr("10.0.0.0/30", 1024) == ["10.0.0.1", "10.0.0.2"]
    assert expand_cidr("10.0.0.5/32", 1024) == ["10.0.0.5"]
    assert len(expand_cidr("10.0.0.0/22", 1024)) == 1022


@pytest.mark.parametrize("bad", ["10.0.0.0/16", "fe80::/64", "nonsense", "10.0.0.0/33"])
def test_expand_cidr_rejects(bad: str) -> None:
    with pytest.raises(ValueError):
        expand_cidr(bad, 1024)


def test_parse_nmap_xml() -> None:
    hits = parse_nmap_xml(NMAP_XML)
    assert [h.ip for h in hits] == ["192.168.1.10", "192.168.1.11"]
    first = hits[0]
    assert (first.mac, first.vendor, first.hostname) == ("AA:BB:CC:DD:EE:FF", "Acme", "nas.lan")
    assert first.open_ports == [22]
    assert hits[1].open_ports == [] and hits[1].mac == ""


@pytest.mark.parametrize(
    ("ports", "expected"),
    [
        ([8006, 22], NodeType.server),
        ([53], NodeType.router),
        ([445, 80], NodeType.nas),
        ([2049], NodeType.nas),
        ([1883], NodeType.iot),
        ([80, 443], NodeType.service),
        ([443], NodeType.service),
        ([22, 80], NodeType.server),
        ([], NodeType.server),
    ],
)
def test_suggest_type(ports: list[int], expected: NodeType) -> None:
    assert suggest_type(HostHit(ip="1.1.1.1", open_ports=ports)) == expected


async def test_scan_python_finds_open_port() -> None:
    async def handler(_r, writer) -> None:
        writer.close()

    server = await asyncio.start_server(handler, "127.0.0.1", 0)
    port = server.sockets[0].getsockname()[1]
    seen: list[float] = []
    try:
        hits = await scan_python(["127.0.0.1"], [port], on_progress=seen.append)
    finally:
        server.close()
        await server.wait_closed()
    assert [h.ip for h in hits] == ["127.0.0.1"]
    assert hits[0].open_ports == [port]
    assert seen[-1] == 1.0


async def test_scan_python_refused_counts_as_alive() -> None:
    server = await asyncio.start_server(lambda r, w: None, "127.0.0.1", 0)
    port = server.sockets[0].getsockname()[1]
    server.close()
    await server.wait_closed()
    hits = await scan_python(["127.0.0.1"], [port])
    assert len(hits) == 1 and hits[0].open_ports == []


def test_nmap_args_with_ports_has_no_ping_only() -> None:
    args = nmap_args("10.0.0.0/30", [22, 80])
    assert "-sn" not in args
    assert args[args.index("-p") + 1] == "22,80"


def test_nmap_args_without_ports_is_ping_scan() -> None:
    args = nmap_args("10.0.0.0/30", [])
    assert "-sn" in args
    assert "-p" not in args


@pytest.mark.skipif(shutil.which("nmap") is None, reason="nmap not installed")
async def test_scan_nmap_smoke_localhost() -> None:
    hits = await scan_nmap("127.0.0.1/32", [22])
    assert [h.ip for h in hits] == ["127.0.0.1"]
