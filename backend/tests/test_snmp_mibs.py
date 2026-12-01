import pytest
from snmpfake import FakeClient, switch_tables

from gridhaven.models.port import PortState
from gridhaven.snmp import mibs
from gridhaven.snmp.client import SnmpError, SnmpTimeout


async def test_interfaces() -> None:
    res = await mibs.collect(FakeClient(switch_tables(), broken={mibs.IF_ALIAS}))
    p1, p2 = res.ports[1], res.ports[2]
    assert (p1.name, p1.alias, p1.state, p1.speed_mbps) == ("Gi1/0/1", "", PortState.up, 1000)
    assert p2.state == PortState.disabled
    assert p2.speed_mbps == 100  # ifHighSpeed 0: falls back to ifSpeed / 1e6
    assert res.ports[3].state == PortState.up
    assert res.skipped == [mibs.IF_ALIAS]  # absent optional MIBs are skipped, not fatal


async def test_oper_states() -> None:
    t = switch_tables(**{mibs.IF_OPER: {"1": 2, "2": 7, "3": 1}, mibs.IF_ADMIN: {"1": 1}})
    res = await mibs.collect(FakeClient(t))
    assert res.ports[1].state == PortState.down
    assert res.ports[2].state == PortState.unknown


async def test_fdb_bridge_and_qbridge() -> None:
    t = switch_tables(
        **{
            mibs.BRIDGE_PORT_IF: {"10": 1},
            mibs.BRIDGE_FDB_PORT: {"0.17.34.51.68.85": 10},
            mibs.QBRIDGE_FDB_PORT: {"1.170.187.204.221.238.255": 2},
        }
    )
    res = await mibs.collect(FakeClient(t))
    assert res.ports[1].macs == ["00:11:22:33:44:55"]
    assert res.ports[2].macs == ["aa:bb:cc:dd:ee:ff"]


async def test_lldp() -> None:
    t = switch_tables(
        **{
            mibs.LLDP_REM_CHASSIS: {"0.1.1": bytes.fromhex("aabbccddeeff")},
            mibs.LLDP_REM_PORT: {"0.1.1": b"Gi0/5"},
            mibs.LLDP_REM_SYSNAME: {"0.1.1": b"edge-sw"},
            mibs.LLDP_REM_MAN_ADDR: {"0.1.1.1.4.10.0.0.9": 2},
        }
    )
    n = (await mibs.collect(FakeClient(t))).ports[1].neighbours
    assert [(x.chassis_id, x.port_id, x.name, x.ip) for x in n] == [
        ("aa:bb:cc:dd:ee:ff", "Gi0/5", "edge-sw", "10.0.0.9")
    ]


async def test_failures() -> None:
    with pytest.raises(SnmpTimeout):
        await mibs.collect(FakeClient({}, fail=SnmpTimeout("no response")))
    with pytest.raises(SnmpError):
        await mibs.collect(FakeClient({}, fail=SnmpError("wrongDigest")))
    assert (await mibs.collect(FakeClient({}))).ports == {}
