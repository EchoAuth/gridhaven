import hashlib
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from gridhaven import events_log
from gridhaven.db import utcnow
from gridhaven.health import evaluate
from gridhaven.models import (
    BackupJob,
    Cable,
    Canvas,
    Check,
    CheckKind,
    ConfigSnapshot,
    DnsRecord,
    Domain,
    Exposure,
    HealthItem,
    HealthKind,
    Link,
    LinkKind,
    LogEntry,
    Node,
    NodePort,
    NodeType,
    Page,
    PageRevision,
    PendingUpdate,
    PortSource,
    PortState,
    Subnet,
    UpsDevice,
    Vlan,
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


GW_CONFIG = """hostname edge-gw
interface wan
  dhcp
interface lan
  address 192.168.1.1/24
firewall
  allow lan -> wan
  deny wan -> lan
dns
  upstream 192.168.20.53
ntp
  server pool.ntp.org
"""

NAS_LOGS = (
    (6, "daemon", "smbd", "connection from 192.168.20.31 accepted"),
    (6, "daemon", "smbd", "session opened for user media"),
    (5, "daemon", "snmpd", "Connection from UDP: [192.168.20.2]:41231"),
    (6, "cron", "cron", "(root) CMD (/usr/local/bin/restic-nightly)"),
    (4, "kern", "kernel", "ata2: link is slow to respond, please be patient"),
    (3, "kern", "kernel", "ata2.00: failed command: READ FPDMA QUEUED"),
    (4, "kern", "kernel", "sd 2:0:0:0: [sdb] tag#14 timing out command"),
    (2, "kern", "smartd", "Device: /dev/sdb [SAT], 48 Currently unreadable sectors"),
    (6, "authpriv", "sshd", "Accepted publickey for admin from 192.168.1.40 port 52222"),
    (5, "authpriv", "sshd", "pam_unix(sshd:session): session opened for user admin"),
    (4, "authpriv", "sshd", "Failed password for invalid user test from 203.0.113.9"),
    (6, "daemon", "smbd", "session closed for user media"),
    (7, "daemon", "nfsd", "nfsd: starting 8 threads"),
    (6, "cron", "cron", "(root) CMD (run-parts /etc/cron.hourly)"),
    (3, "daemon", "restic", "offsite: unable to open repository at b2:gridhaven-offsite"),
    (6, "daemon", "restic", "nightly-restic: snapshot 4f9a1c2e saved"),
    (5, "daemon", "systemd", "Started Daily apt download activities."),
    (6, "daemon", "systemd", "Finished Daily apt upgrade and clean activities."),
    (1, "kern", "kernel", "md0: raid5 array degraded, 1 of 2 devices failed"),
    (6, "daemon", "smbd", "connection from 192.168.20.31 closed"),
)


def _seed_configs_logs(session: Session, router: Node, nas: Node, now: datetime) -> None:
    second = GW_CONFIG.replace("192.168.20.53", "192.168.20.54").replace(
        "deny wan -> lan", "deny wan -> any"
    )
    for age, content in ((timedelta(days=9), GW_CONFIG), (timedelta(days=1), second)):
        session.add(
            ConfigSnapshot(
                node_id=router.id,
                name="running",
                content=content,
                sha256=hashlib.sha256(content.encode()).hexdigest(),
                size_bytes=len(content.encode()),
                created_at=now - age,
            )
        )
    for i, (severity, facility, app, message) in enumerate(NAS_LOGS):
        session.add(
            LogEntry(
                node_id=nas.id,
                ts=now - timedelta(minutes=(len(NAS_LOGS) - i) * 7),
                received_at=now,
                severity=severity,
                facility=facility,
                app=app,
                host="nas-01",
                message=message,
                source="syslog",
            )
        )


def seed_demo(session: Session) -> bool:
    """Fill an empty database with a demo homelab. Returns False if a canvas already exists."""
    if session.scalar(select(Canvas.id).limit(1)) is not None:
        return False

    canvas = Canvas(
        name="Home lab",
        description="Demo homelab: one rack, one AP, a few VLANs.",
        viewport_json={"x": 0, "y": 0, "zoom": 1},
        is_default=True,
        layout_saved=False,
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
        width=0,
        height=0,
    )
    servers = Zone(
        canvas=canvas,
        name="VLAN 20 Servers",
        kind=ZoneKind.vlan,
        vlan_id=20,
        color="blue",
        x=0,
        y=0,
        width=0,
        height=0,
    )
    iot = Zone(
        canvas=canvas,
        name="VLAN 30 IoT",
        kind=ZoneKind.vlan,
        vlan_id=30,
        color="amber",
        x=0,
        y=0,
        width=0,
        height=0,
    )
    session.add_all([core, servers, iot])
    session.flush()

    def node(type_: NodeType, label: str, zone: Zone, x: float, y: float, **kw) -> Node:  # type: ignore[no-untyped-def]
        n = Node(
            canvas=canvas, zone_id=zone.id, type=type_, label=label, hostname=label, x=x, y=y, **kw
        )
        session.add(n)
        return n

    gw = node(
        NodeType.router,
        "edge-gw",
        core,
        0,
        0,
        ip="192.168.1.1",
        mac="52:54:00:00:01:01",
        model_slug="ubiquiti-udm-pro",
    )
    sw = node(
        NodeType.switch,
        "core-sw",
        core,
        0,
        0,
        ip="192.168.1.2",
        mac="52:54:00:00:01:02",
        model_slug="mikrotik-crs326-24g-2s",
    )
    panel = node(
        NodeType.service,
        "patch-01",
        core,
        0,
        0,
        notes="Rack patch panel between core-sw and the servers.",
        model_slug="generic-patch-24",
    )
    ap = node(
        NodeType.ap,
        "ap-hall",
        core,
        0,
        0,
        ip="192.168.1.3",
        mac="52:54:00:00:01:03",
        model_slug="ubiquiti-u6-lite",
    )
    pve = node(
        NodeType.server,
        "pve-01",
        servers,
        0,
        0,
        ip="192.168.20.10",
        mac="52:54:00:00:20:10",
        notes="Proxmox VE host.",
        model_slug="generic-1u-server",
        meta_json={
            "cpu_cores": 8,
            "ram_gb": 64,
            "services": [{"name": "SSH", "port": 22}, {"name": "Proxmox", "port": 8006}],
        },
    )
    nas = node(
        NodeType.nas,
        "nas-01",
        servers,
        0,
        0,
        ip="192.168.20.20",
        model_slug="synology-ds920",
        meta_json={"services": [{"name": "SSH", "port": 22}, {"name": "SMB", "port": 445}]},
    )
    plug = node(NodeType.iot, "plug-office", iot, 0, 0, ip="192.168.30.31")
    session.flush()

    docker = node(NodeType.vm, "vm-docker", servers, 0, 0, ip="192.168.20.11", parent_id=pve.id)
    ha = node(NodeType.vm, "vm-ha", servers, 0, 0, ip="192.168.20.12", parent_id=pve.id)
    pihole = node(
        NodeType.container, "ct-pihole", servers, 0, 0, ip="192.168.20.13", parent_id=pve.id
    )
    session.flush()
    grafana = node(
        NodeType.service,
        "grafana",
        servers,
        0,
        0,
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
    made: dict[str, Link] = {}
    for src, dst, kind, label, vlan, speed in links:
        link = Link(
            canvas=canvas,
            source_id=src.id,
            target_id=dst.id,
            kind=kind,
            label=label,
            vlan_id=vlan,
            speed_mbps=speed,
        )
        session.add(link)
        made[label] = link
    session.flush()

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

    def port(number: int, group: str = "lan", **kw) -> None:  # type: ignore[no-untyped-def]
        session.add(
            NodePort(node_id=sw.id, group_id=group, number=number, source=PortSource.manual, **kw)
        )

    port(25, "sfp-plus", state=PortState.up, speed_mbps=10000)
    port(1, state=PortState.up, speed_mbps=10000)
    port(2, state=PortState.up, speed_mbps=10000)
    port(3, state=PortState.up, vlan_id=1, tagged_vlans=[20, 30])
    port(5, state=PortState.up, mac="52:54:00:00:30:31")

    def cable(a: tuple[Node, str, str], b: tuple[Node, str, str], link: Link | None) -> None:
        session.add(
            Cable(
                canvas_id=canvas.id,
                a_node_id=a[0].id,
                a_port_key=a[1],
                a_side=a[2],
                b_node_id=b[0].id,
                b_port_key=b[1],
                b_side=b[2],
                link_id=link.id if link else None,
            )
        )

    cable((sw, "sfp-plus:25", "front"), (gw, "sfp-lan:9", "front"), made["uplink"])
    cable((sw, "lan:2", "front"), (nas, "lan:1", "front"), made["storage"])
    cable((sw, "lan:3", "front"), (ap, "lan:1", "front"), made["PoE"])
    # switch -> panel front 1, panel rear 1 -> server; the trunk link is the path's Map link
    cable((sw, "lan:1", "front"), (panel, "ports:1", "front"), None)
    cable((panel, "ports:1", "rear"), (pve, "lan:1", "front"), made["trunk"])

    now = utcnow()
    scrub = (now - timedelta(days=9)).isoformat()
    cert = {"expires_at": (now + timedelta(days=12, hours=6)).isoformat(), "issuer": "Lab CA"}
    health: list[tuple[Node, HealthKind, str, dict]] = [  # type: ignore[type-arg]
        (pve, HealthKind.cert, "pve.home.arpa", cert | {"subject": "pve.home.arpa"}),
        (pve, HealthKind.psu, "PSU 1", {"status": "ok", "watts": 142}),
        (pve, HealthKind.sensor, "CPU temp", {"type": "temp", "value": 58, "unit": "C"}),
        (pve, HealthKind.sensor, "Fan 1", {"type": "fan", "value": 3400, "unit": "rpm"}),
        (
            nas,
            HealthKind.pool,
            "tank",
            {"used_pct": 84, "status": "online", "last_scrub_at": scrub},
        ),
        (nas, HealthKind.disk, "/dev/sda", {"smart": "passed", "wear_pct": 12, "temp_c": 36}),
        (nas, HealthKind.disk, "/dev/sdb", {"smart": "failed", "reallocated": 48}),
        (nas, HealthKind.psu, "PSU 2", {"status": "absent"}),
        (docker, HealthKind.container, "grafana", {"health": "healthy", "status": "Up 6 days"}),
        (docker, HealthKind.container, "loki", {"health": "unhealthy", "status": "Up 2 hours"}),
    ]
    for owner, kind, name, data in health:
        state, detail = evaluate(kind, data, None, None, now)
        session.add(
            HealthItem(
                node_id=owner.id,
                kind=kind,
                name=name,
                source="manual",
                data=data,
                state=state,
                detail=detail,
            )
        )

    session.add_all(
        [
            BackupJob(
                node_id=nas.id,
                name="nightly-restic",
                tool="restic",
                target="/mnt/backup/restic",
                last_run_at=now - timedelta(hours=5),
                last_status="success",
                last_size_bytes=48_318_382_080,
            ),
            BackupJob(
                node_id=nas.id,
                name="offsite",
                tool="rclone",
                target="b2:gridhaven-offsite",
                last_run_at=now - timedelta(days=3),
                last_status="failed",
            ),
            UpsDevice(
                node_id=nas.id,
                name="ups-rack",
                load_pct=34,
                runtime_s=1800,
                battery_pct=100,
                observed_at=now,
            ),
            PendingUpdate(
                node_id=nas.id,
                package="openssl",
                current_version="3.0.11",
                new_version="3.0.13",
                security=True,
                manager="apt",
            ),
            PendingUpdate(
                node_id=nas.id,
                package="linux-image-generic",
                current_version="6.8.0-40",
                new_version="6.8.0-45",
                manager="apt",
            ),
            PendingUpdate(
                node_id=nas.id,
                package="smartmontools",
                current_version="7.3",
                new_version="7.4",
                manager="apt",
            ),
        ]
    )

    _seed_configs_logs(session, gw, nas, now)

    vlans = {
        vid: Vlan(canvas_id=canvas.id, vid=vid, name=name)
        for vid, name in ((1, "lan"), (20, "servers"), (30, "iot"))
    }
    session.add_all(vlans.values())
    session.flush()
    for vid, net in ((1, "192.168.1"), (20, "192.168.20"), (30, "192.168.30")):
        session.add(
            Subnet(
                canvas_id=canvas.id,
                cidr=f"{net}.0/24",
                name=vlans[vid].name,
                vlan_id=vlans[vid].id,
                gateway=f"{net}.1",
                dhcp_start=f"{net}.100",
                dhcp_end=f"{net}.199",
            )
        )

    domain = Domain(
        canvas_id=canvas.id,
        name="example.home",
        registrar="Example Registrar",
        expires_at=utcnow() + timedelta(days=20),
        auto_renew=False,
    )
    session.add(domain)
    session.flush()
    session.add_all(
        [
            DnsRecord(domain_id=domain.id, name="nas", type="A", value=nas.ip, node_id=nas.id),
            Exposure(
                canvas_id=canvas.id,
                kind="tunnel",
                hostname="grafana.example.home",
                protocol="https",
                node_id=grafana.id,
                internal_port=3000,
            ),
            Exposure(
                canvas_id=canvas.id,
                kind="port_forward",
                external_port=22,
                protocol="tcp",
                node_id=nas.id,
                internal_port=22,
                intended=False,
            ),
        ]
    )

    for n in (gw, sw, panel, ap, pve, nas, plug, docker, ha, pihole, grafana):
        events_log.record(session, n, "created", "via seed")
    session.commit()
    return True
