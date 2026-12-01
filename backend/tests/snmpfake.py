"""A canned SNMP agent for tests: a dict of base OID -> {suffix: value}."""

from gridhaven.snmp import mibs
from gridhaven.snmp.client import SnmpError, SnmpTimeout


class FakeClient:
    def __init__(
        self,
        tables: dict[str, dict[str, object]],
        fail: Exception | None = None,
        broken: set[str] | None = None,
    ):
        self.tables = tables
        self.fail = fail
        self.broken = broken or set()
        self.walked: list[str] = []

    async def walk(self, oid: str) -> list[tuple[str, object]]:
        self.walked.append(oid)
        if oid in self.broken:
            raise SnmpError("noSuchName")
        if self.fail is not None:
            raise self.fail
        return [(f"{oid}.{suffix}", v) for suffix, v in self.tables.get(oid, {}).items()]


def switch_tables(**extra: dict[str, object]) -> dict[str, dict[str, object]]:
    """Two interfaces: Gi1/0/1 (up, 1G, alias uplink) and Gi1/0/2 (admin down)."""
    t: dict[str, dict[str, object]] = {
        mibs.IF_NAME: {"1": b"Gi1/0/1", "2": b"Gi1/0/2", "3": b"Vl1"},
        mibs.IF_DESCR: {"1": b"GigabitEthernet1/0/1", "2": b"GigabitEthernet1/0/2", "3": b"Vlan1"},
        mibs.IF_ALIAS: {"1": b"uplink"},
        mibs.IF_ADMIN: {"1": 1, "2": 2, "3": 1},
        mibs.IF_OPER: {"1": 1, "2": 2, "3": 1},
        mibs.IF_HIGH_SPEED: {"1": 1000, "2": 0},
        mibs.IF_SPEED: {"2": 100_000_000},
        "1.3.6.1.2.1.1.5": {"0": b"core-sw"},
        "1.3.6.1.2.1.1.1": {"0": b"Acme switch"},
        "1.3.6.1.2.1.2.2.1.1": {"1": 1, "2": 2, "3": 3},
    }
    t.update(extra)
    return t


__all__ = ["FakeClient", "SnmpError", "SnmpTimeout", "switch_tables"]
