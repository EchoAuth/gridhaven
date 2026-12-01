"""Merge stored per-port observations with the catalog model into one view per port."""

from collections.abc import Iterable, Mapping

from gridhaven.catalog.loader import expand_ports
from gridhaven.catalog.schema import ModelDefinition
from gridhaven.models.port import NodePort, PortSource, PortState
from gridhaven.schemas.port import Observation, PortConnection, PortRow

PRIORITY = [
    PortSource.cable,
    PortSource.manual,
    PortSource.lldp,
    PortSource.cdp,
    PortSource.snmp,
    PortSource.mac,
    PortSource.arp,
]
_RANK = {s: i for i, s in enumerate(PRIORITY)}


def port_key(group: str, number: int) -> str:
    return f"{group}:{number}"


def _first(values: Iterable):  # type: ignore[no-untyped-def]
    return next((v for v in values if v is not None), None)


def merge_ports(
    model: ModelDefinition, rows: Iterable[NodePort], labels: Mapping[int, str]
) -> list[PortRow]:
    by_port: dict[tuple[str, int], list[NodePort]] = {}
    for row in rows:
        by_port.setdefault((row.group_id, row.number), []).append(row)

    merged: list[PortRow] = []
    for port in expand_ports(model):
        obs = sorted(by_port.get((port.group, port.number), []), key=lambda r: _RANK[r.source])
        state = _first(r.state for r in obs if r.state != PortState.unknown) or PortState.unknown
        connected_row = _first(r for r in obs if r.connected_node_id is not None)
        connected = None
        if connected_row is not None:
            node_id = connected_row.connected_node_id
            connected = PortConnection(
                node_id=node_id,
                label=labels.get(node_id, ""),
                port_key=connected_row.connected_port_key,
            )
        if connected is not None:
            panel = "known"
        elif state == PortState.up or any(r.mac for r in obs):
            panel = "unidentified"
        else:
            panel = "nolink"
        merged.append(
            PortRow(
                key=port_key(port.group, port.number),
                group=port.group,
                number=port.number,
                label=port.label,
                type=port.type,
                poe_capable=port.poe,
                state=state,
                speed_mbps=_first(r.speed_mbps for r in obs),
                poe_watts=_first(r.poe_watts for r in obs),
                vlan_id=_first(r.vlan_id for r in obs),
                tagged_vlans=_first(r.tagged_vlans or None for r in obs) or [],
                description=_first(r.description or None for r in obs) or "",
                connected=connected,
                panel_state=panel,
                sources=[Observation.model_validate(r) for r in obs],
            )
        )
    return merged
