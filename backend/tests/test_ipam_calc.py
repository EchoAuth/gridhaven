from datetime import UTC, datetime, timedelta

from gridhaven.ipam import calc
from gridhaven.ipam.calc import LeaseAddr, NodeAddr, parse_network

NOW = datetime(2026, 12, 1, 12, 0, tzinfo=UTC)


def net(cidr: str) -> calc.IPNetwork:
    n = parse_network(cidr)
    assert n is not None
    return n


def test_size() -> None:
    assert calc.subnet_size(net("10.0.0.0/24")) == 254
    assert calc.subnet_size(net("10.0.0.0/30")) == 2
    assert calc.subnet_size(net("10.0.0.0/31")) == 2
    assert calc.subnet_size(net("10.0.0.1/32")) == 1
    assert calc.subnet_size(net("fd00::/64")) == 2**32
    assert calc.subnet_size(net("fd00::/120")) == 256


def test_normalisers() -> None:
    assert str(net("192.168.1.77/24")) == "192.168.1.0/24"
    assert parse_network("nope") is None
    assert calc.normalize_mac("AA-BB-CC-DD-EE-FF") == "aa:bb:cc:dd:ee:ff"
    assert calc.normalize_mac("aabb.ccdd.eeff") == "aa:bb:cc:dd:ee:ff"
    assert calc.normalize_mac("aa:bb") is None
    assert calc.normalize_ip(" 10.0.0.1 ") == "10.0.0.1"
    assert calc.normalize_ip("10.0.0") is None


def test_used_counts_nodes_and_unexpired_leases() -> None:
    nodes = [NodeAddr(i, f"n{i}", "server", f"10.0.0.{i}") for i in (1, 2, 3)]
    nodes.append(NodeAddr(9, "far", "server", "10.9.9.9"))
    leases = [
        LeaseAddr("10.0.0.50", "aa:aa:aa:aa:aa:01", expires_at=NOW + timedelta(hours=1)),
        LeaseAddr("10.0.0.51", "aa:aa:aa:aa:aa:02", expires_at=NOW - timedelta(seconds=1)),
        LeaseAddr("10.0.0.3", "aa:aa:aa:aa:aa:03"),  # same IP as a node: counted once
    ]
    used = calc.used_ips(net("10.0.0.0/24"), nodes, leases, NOW)
    assert used == {"10.0.0.1", "10.0.0.2", "10.0.0.3", "10.0.0.50"}
    assert calc.utilisation(4, 254) == 4 / 254
    assert calc.utilisation(1, 0) == 0.0


def test_duplicate_node_ip_ignores_service_nodes() -> None:
    nodes = [
        NodeAddr(1, "docker", "vm", "10.0.0.5", "52:54:00:00:00:01"),
        NodeAddr(2, "grafana", "service", "10.0.0.5"),
    ]
    assert calc.find_conflicts(nodes, [], NOW) == []
    nodes.append(NodeAddr(3, "other", "server", "10.0.0.5"))
    found = calc.find_conflicts(nodes, [], NOW)
    assert [(c.kind, c.node_ids) for c in found] == [("duplicate_node_ip", [1, 3])]


def test_lease_conflicts() -> None:
    nodes = [NodeAddr(1, "nas", "nas", "10.0.0.20", "aa:aa:aa:aa:aa:20")]
    leases = [
        LeaseAddr("10.0.0.20", "bb:bb:bb:bb:bb:20"),
        LeaseAddr("10.0.0.30", "cc:cc:cc:cc:cc:01"),
        LeaseAddr("10.0.0.30", "cc:cc:cc:cc:cc:02"),
        LeaseAddr("10.0.0.31", "cc:cc:cc:cc:cc:01"),
        LeaseAddr("10.0.0.31", "cc:cc:cc:cc:cc:02", expires_at=NOW - timedelta(days=1)),
    ]
    found = {(c.ip, c.kind) for c in calc.find_conflicts(nodes, leases, NOW)}
    assert found == {("10.0.0.20", "lease_mac_mismatch"), ("10.0.0.30", "lease_duplicate_ip")}


def test_node_without_mac_never_mismatches() -> None:
    nodes = [NodeAddr(1, "x", "server", "10.0.0.2", "")]
    assert calc.find_conflicts(nodes, [LeaseAddr("10.0.0.2", "bb:bb:bb:bb:bb:20")], NOW) == []


def test_address_view() -> None:
    n = net("10.0.0.0/24")
    nodes = [
        NodeAddr(1, "docker", "vm", "10.0.0.11"),
        NodeAddr(2, "grafana", "service", "10.0.0.11"),
        NodeAddr(3, "sw", "switch", "10.0.0.2", "aa:aa:aa:aa:aa:02"),
    ]
    leases = [
        LeaseAddr("10.0.0.120", "dd:dd:dd:dd:dd:01", "phone", NOW + timedelta(hours=1)),
        LeaseAddr("10.0.0.2", "dd:dd:dd:dd:dd:02", "stray", NOW + timedelta(hours=1)),
        LeaseAddr("10.0.0.130", "dd:dd:dd:dd:dd:03", expires_at=NOW - timedelta(hours=1)),
    ]
    conflicts = calc.conflicts_in(n, calc.find_conflicts(nodes, leases, NOW))
    rows = calc.address_view(
        n,
        nodes,
        leases,
        gateway="10.0.0.1",
        dhcp_start="10.0.0.100",
        dhcp_end="10.0.0.199",
        conflicts=conflicts,
        now=NOW,
    )
    assert [r.ip for r in rows] == ["10.0.0.1", "10.0.0.2", "10.0.0.11", "10.0.0.120"]
    gw, sw, docker, phone = rows
    assert gw.is_gateway and gw.node_id is None and not gw.in_dhcp_range
    assert sw.conflict and sw.node_label == "sw" and sw.lease_hostname == "stray"
    assert docker.node_label == "docker" and not docker.conflict
    assert phone.in_dhcp_range and phone.node_id is None and phone.mac == "dd:dd:dd:dd:dd:01"
