from datetime import UTC, datetime

from gridhaven.catalog.schema import ModelDefinition
from gridhaven.models import NodePort, PortSource, PortState
from gridhaven.ports import merge_ports

MODEL = ModelDefinition.model_validate(
    {
        "slug": "test-box",
        "vendor": "Acme",
        "name": "Box",
        "kind": "switch",
        "groups": [{"id": "lan", "type": "rj45", "count": 3, "poe": "1"}],
    }
)
NOW = datetime(2026, 1, 1, tzinfo=UTC)


def obs(number: int, source: PortSource, **kw) -> NodePort:
    defaults = {
        "state": PortState.unknown,
        "speed_mbps": None,
        "poe_watts": None,
        "vlan_id": None,
        "tagged_vlans": [],
        "description": "",
        "connected_node_id": None,
        "connected_port_key": None,
        "mac": "",
    }
    defaults.update(kw)
    return NodePort(group_id="lan", number=number, source=source, observed_at=NOW, **defaults)


def by_key(rows: list[NodePort], labels: dict[int, str] | None = None) -> dict:
    return {p.key: p for p in merge_ports(MODEL, rows, labels or {})}


def test_catalog_order_and_empty() -> None:
    ports = merge_ports(MODEL, [], {})
    assert [p.key for p in ports] == ["lan:1", "lan:2", "lan:3"]
    assert [p.poe_capable for p in ports] == [True, False, False]
    assert all(p.panel_state == "nolink" and p.state == "unknown" for p in ports)


def test_priority_order_and_sources_sorted() -> None:
    rows = [
        obs(1, PortSource.arp, state=PortState.down, vlan_id=5),
        obs(1, PortSource.lldp, state=PortState.up, vlan_id=10),
        obs(1, PortSource.manual, state=PortState.disabled, vlan_id=20),
    ]
    port = by_key(rows)["lan:1"]
    assert port.state == PortState.disabled and port.vlan_id == 20
    assert [s.source for s in port.sources] == ["manual", "lldp", "arp"]


def test_per_field_fallback() -> None:
    rows = [
        obs(1, PortSource.manual, state=PortState.unknown, description="uplink"),
        obs(1, PortSource.snmp, state=PortState.up, speed_mbps=1000, tagged_vlans=[20]),
        obs(1, PortSource.lldp, vlan_id=7, poe_watts=4.5),
    ]
    port = by_key(rows)["lan:1"]
    assert port.state == PortState.up
    assert port.speed_mbps == 1000 and port.vlan_id == 7 and port.poe_watts == 4.5
    assert port.tagged_vlans == [20] and port.description == "uplink"


def test_panel_states() -> None:
    rows = [
        obs(1, PortSource.manual, connected_node_id=9, connected_port_key="lan:2"),
        obs(2, PortSource.snmp, state=PortState.up),
        obs(3, PortSource.mac, mac="aa:bb"),
    ]
    ports = by_key(rows, {9: "pve-01"})
    assert ports["lan:1"].panel_state == "known"
    assert ports["lan:1"].connected.label == "pve-01"
    assert ports["lan:1"].connected.port_key == "lan:2"
    assert ports["lan:2"].panel_state == "unidentified"
    assert ports["lan:3"].panel_state == "unidentified"
    only_down = by_key([obs(2, PortSource.snmp, state=PortState.down)])
    assert only_down["lan:2"].panel_state == "nolink"


def test_rows_for_unknown_ports_dropped() -> None:
    rows = [
        obs(99, PortSource.manual, state=PortState.up),
        NodePort(
            group_id="other",
            number=1,
            source=PortSource.manual,
            state=PortState.up,
            tagged_vlans=[],
            description="",
            mac="",
            observed_at=NOW,
        ),
    ]
    ports = merge_ports(MODEL, rows, {})
    assert len(ports) == 3 and all(p.panel_state == "nolink" for p in ports)
