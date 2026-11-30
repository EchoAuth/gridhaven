from sqlalchemy import select
from sqlalchemy.orm import Session

from gridhaven.models import (
    Canvas,
    Check,
    CheckKind,
    Link,
    LinkKind,
    Node,
    NodeType,
    Page,
    PageRevision,
    Zone,
    ZoneKind,
)

OVERVIEW_MD = """# Network overview

Everything hangs off `edge-gw`, which hands a 2.5G uplink to `core-sw`.
Compute lives on [[pve-01]] (VLAN 20); the Pi-hole container answers DNS for every VLAN.
IoT gear sits on VLAN 30 and only reaches the internet.

## Maintenance

- Back up the Proxmox host to [[nas-01]] every night.
- Firmware for `ap-hall` is updated by hand, one month after release.
"""

PVE_MD = """# pve-01

Proxmox VE host, 8 cores, 64 GB RAM. Web UI on port 8006.

## Guests

- `vm-docker`: container workloads, including Grafana.
- `vm-ha`: Home Assistant OS.
- `ct-pihole`: DNS and ad blocking.

Backed up nightly to [[nas-01]]; see [[network-overview]] for the wider layout.
"""

NAS_MD = """# nas-01

Storage host on VLAN 20, reachable at 192.168.20.20.

## Shares

- `media`: SMB share for the media library.
- `backups`: SMB share, target for the nightly [[pve-01]] backup.
- `documents`: SMB share for scanned paperwork.

## Backup target

[[pve-01]] writes a full backup to `backups` every night. Keep two weeks of history.
See [[network-overview]] for where this host sits.
"""


def seed_demo(session: Session) -> bool:
    """Fill an empty database with a demo homelab. Returns False if a canvas already exists."""
    if session.scalar(select(Canvas.id).limit(1)) is not None:
        return False

    canvas = Canvas(
        name="Home lab",
        description="Demo homelab: one rack, one AP, a few VLANs.",
        viewport_json={"x": 0, "y": 0, "zoom": 1},
        is_default=True,
    )
    session.add(canvas)
    session.flush()

    core = Zone(
        canvas=canvas,
        name="Core",
        kind=ZoneKind.zone,
        color="slate",
        x=0,
        y=0,
        width=640,
        height=200,
    )
    servers = Zone(
        canvas=canvas,
        name="VLAN 20 Servers",
        kind=ZoneKind.vlan,
        vlan_id=20,
        color="blue",
        x=0,
        y=320,
        width=640,
        height=320,
    )
    iot = Zone(
        canvas=canvas,
        name="VLAN 30 IoT",
        kind=ZoneKind.vlan,
        vlan_id=30,
        color="amber",
        x=680,
        y=320,
        width=320,
        height=320,
    )
    session.add_all([core, servers, iot])
    session.flush()

    def node(type_: NodeType, label: str, zone: Zone, x: float, y: float, **kw) -> Node:  # type: ignore[no-untyped-def]
        n = Node(
            canvas=canvas, zone_id=zone.id, type=type_, label=label, hostname=label, x=x, y=y, **kw
        )
        session.add(n)
        return n

    gw = node(NodeType.router, "edge-gw", core, 40, 40, ip="192.168.1.1", mac="52:54:00:00:01:01")
    sw = node(NodeType.switch, "core-sw", core, 240, 40, ip="192.168.1.2", mac="52:54:00:00:01:02")
    ap = node(NodeType.ap, "ap-hall", core, 440, 40, ip="192.168.1.3", mac="52:54:00:00:01:03")
    pve = node(
        NodeType.server,
        "pve-01",
        servers,
        40,
        360,
        ip="192.168.20.10",
        mac="52:54:00:00:20:10",
        notes="Proxmox VE host.",
        meta_json={"cpu_cores": 8, "ram_gb": 64},
    )
    nas = node(NodeType.nas, "nas-01", servers, 440, 360, ip="192.168.20.20")
    plug = node(NodeType.iot, "plug-office", iot, 720, 360, ip="192.168.30.31")
    session.flush()

    docker = node(NodeType.vm, "vm-docker", servers, 40, 480, ip="192.168.20.11", parent_id=pve.id)
    ha = node(NodeType.vm, "vm-ha", servers, 200, 480, ip="192.168.20.12", parent_id=pve.id)
    pihole = node(
        NodeType.container, "ct-pihole", servers, 360, 480, ip="192.168.20.13", parent_id=pve.id
    )
    session.flush()
    grafana = node(
        NodeType.service,
        "grafana",
        servers,
        200,
        580,
        ip="192.168.20.11",
        notes="Dashboards, port 3000.",
        parent_id=docker.id,
    )
    session.flush()

    links = [
        (gw, sw, LinkKind.ethernet, "uplink", None, 2500),
        (sw, ap, LinkKind.ethernet, "PoE", None, 1000),
        (sw, pve, LinkKind.ethernet, "trunk", None, 10000),
        (sw, nas, LinkKind.ethernet, "storage", 20, 10000),
        (ap, plug, LinkKind.wifi, "2.4 GHz", 30, 72),
        (pve, docker, LinkKind.virtual, "vmbr0", 20, None),
        (pve, ha, LinkKind.virtual, "vmbr0", 20, None),
        (pve, pihole, LinkKind.virtual, "vmbr0", 20, None),
        (docker, grafana, LinkKind.virtual, "docker0", None, None),
        (sw, pve, LinkKind.vlan, "VLAN 20", 20, 10000),
        (sw, ap, LinkKind.vlan, "VLAN 30", 30, 1000),
    ]
    for src, dst, kind, label, vlan, speed in links:
        session.add(
            Link(
                canvas=canvas,
                source_id=src.id,
                target_id=dst.id,
                kind=kind,
                label=label,
                vlan_id=vlan,
                speed_mbps=speed,
            )
        )

    session.add_all(
        [
            Check(node_id=gw.id, kind=CheckKind.icmp, target="192.168.1.1"),
            Check(node_id=sw.id, kind=CheckKind.icmp, target="192.168.1.2"),
            Check(node_id=nas.id, kind=CheckKind.tcp, target="192.168.20.20", port=445),
            Check(node_id=pihole.id, kind=CheckKind.tcp, target="192.168.20.13", port=53),
            Check(node_id=pve.id, kind=CheckKind.tcp, target="192.168.20.10", port=8006),
            Check(
                node_id=grafana.id,
                kind=CheckKind.http,
                target="http://192.168.20.11:3000/login",
                port=3000,
                expect_status=200,
                keyword="Grafana",
            ),
        ]
    )

    for slug, title, body, node_id in [
        ("network-overview", "Network overview", OVERVIEW_MD, None),
        ("pve-01", "pve-01", PVE_MD, pve.id),
        ("nas-01", "nas-01", NAS_MD, nas.id),
    ]:
        page = Page(slug=slug, title=title, body_md=body, node_id=node_id)
        page.revisions.append(PageRevision(rev=1, title=title, body_md=body))
        session.add(page)

    session.commit()
    return True
