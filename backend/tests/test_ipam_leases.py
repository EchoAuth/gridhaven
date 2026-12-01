from datetime import UTC, datetime

from gridhaven.ipam.leases import parse_csv, parse_dnsmasq, parse_isc

DNSMASQ = """\
1796126400 AA:BB:CC:DD:EE:01 192.168.1.101 laptop 01:aa:bb:cc:dd:ee:01
0 aa:bb:cc:dd:ee:02 192.168.1.102 * *
1796126400 aa:bb:cc:dd:ee:03 not-an-ip phone *
"""

ISC = """\
# dhcpd leases
lease 192.168.1.110 {
  starts 3 2026/12/02 10:00:00;
  ends 3 2026/12/02 22:00:00;
  hardware ethernet aa:bb:cc:dd:ee:10;
  client-hostname "printer";
}
lease 192.168.1.111 {
  ends never;
  hardware ethernet AA:BB:CC:DD:EE:11;
}
lease 999.1.1.1 {
  hardware ethernet aa:bb:cc:dd:ee:12;
}
"""

CSV = """\
ip,mac,hostname,expires
192.168.1.120,aa:bb:cc:dd:ee:20,tv,2026-12-02T10:00:00Z
192.168.1.121,AA-BB-CC-DD-EE-21,,
192.168.1.122,aa:bb:cc:dd:ee:22,cam,yesterday
"""


def test_dnsmasq() -> None:
    res = parse_dnsmasq(DNSMASQ)
    assert [(x.ip, x.mac, x.hostname) for x in res.leases] == [
        ("192.168.1.101", "aa:bb:cc:dd:ee:01", "laptop"),
        ("192.168.1.102", "aa:bb:cc:dd:ee:02", ""),
    ]
    assert res.leases[0].expires_at == datetime.fromtimestamp(1796126400, UTC)
    assert res.leases[1].expires_at is None
    assert [e[0] for e in res.errors] == [3]


def test_dnsmasq_short_line() -> None:
    res = parse_dnsmasq("garbage\n")
    assert res.leases == [] and res.errors[0][0] == 1


def test_isc() -> None:
    res = parse_isc(ISC)
    assert [(x.ip, x.mac, x.hostname) for x in res.leases] == [
        ("192.168.1.110", "aa:bb:cc:dd:ee:10", "printer"),
        ("192.168.1.111", "aa:bb:cc:dd:ee:11", ""),
    ]
    assert res.leases[0].expires_at == datetime(2026, 12, 2, 22, 0, tzinfo=UTC)
    assert res.leases[1].expires_at is None
    assert [e[0] for e in res.errors] == [12]
    assert res.leases[0].line == 2


def test_isc_unclosed_block() -> None:
    res = parse_isc("lease 10.0.0.1 {\n  hardware ethernet aa:bb:cc:dd:ee:10;\n")
    assert res.leases == [] and res.errors[0][0] == 1


def test_csv() -> None:
    res = parse_csv(CSV)
    assert [(x.ip, x.mac, x.hostname) for x in res.leases] == [
        ("192.168.1.120", "aa:bb:cc:dd:ee:20", "tv"),
        ("192.168.1.121", "aa:bb:cc:dd:ee:21", ""),
    ]
    assert res.leases[0].expires_at == datetime(2026, 12, 2, 10, 0, tzinfo=UTC)
    assert res.leases[1].expires_at is None
    assert [e[0] for e in res.errors] == [4]


def test_csv_bad_header() -> None:
    res = parse_csv("host,addr\nx,y\n")
    assert res.leases == [] and res.errors[0][0] == 1
