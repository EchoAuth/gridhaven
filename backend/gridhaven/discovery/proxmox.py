"""Read-only Proxmox VE inventory import. The token secret lives only in one request header."""

from dataclasses import dataclass
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from gridhaven.models import DiscoveredHost, Node, SpecSource
from gridhaven.models.canvas import NodeType
from gridhaven.specs import apply_specs

TIMEOUT = 10.0
SUGGESTED = {"node": NodeType.server, "qemu": NodeType.vm, "lxc": NodeType.container}


class ProxmoxError(Exception):
    pass


@dataclass
class PveItem:
    key: str
    kind: str
    name: str
    ip: str
    vmid: int | None
    pve_node: str
    parent_key: str | None
    status: str
    cpus: int | None
    maxmem: int | None
    specs: dict | None = None


def _lxc_ip(data: Any) -> str:
    for iface in data or []:
        if iface.get("name") == "lo":
            continue
        inet = str(iface.get("inet") or "").split("/")[0]
        if inet and not inet.startswith("127."):
            return inet
    return ""


def _qemu_ip(data: Any) -> str:
    result = data.get("result") if isinstance(data, dict) else data
    for iface in result or []:
        if iface.get("name") == "lo":
            continue
        for addr in iface.get("ip-addresses") or []:
            ip = str(addr.get("ip-address") or "")
            if addr.get("ip-address-type") == "ipv4" and ip and not ip.startswith("127."):
                return ip
    return ""


def _num(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return float(value)


def _int(value: Any) -> int | None:
    n = _num(value)
    return int(n) if n is not None and n >= 0 else None


def _gb_ram(value: Any) -> float | None:
    n = _num(value)
    return round(n / 1024**3, 1) if n is not None and n > 0 else None


def _disk_kind(disk: dict) -> str:
    kind = str(disk.get("type") or "").lower()
    if kind == "nvme" or str(disk.get("devpath") or "").startswith("/dev/nvme"):
        return "nvme"
    return {"ssd": "sata_ssd", "hdd": "hdd"}.get(kind, "other")


def _disk_health(disk: dict) -> str:
    health = str(disk.get("health") or "").upper()
    if health in ("PASSED", "OK"):
        return "ok"
    return "failed" if health == "FAILED" else "unknown"


def _host_specs(status: Any, disks: Any) -> dict | None:
    fields: dict[str, Any] = {}
    if isinstance(status, dict):
        cpu = status.get("cpuinfo") if isinstance(status.get("cpuinfo"), dict) else {}
        mem = status.get("memory") if isinstance(status.get("memory"), dict) else {}
        model = str(cpu.get("model") or "").strip()[:120]
        cores = _int(cpu.get("cores"))
        threads = _int(cpu.get("cpus"))
        if cores is not None:
            cores *= _int(cpu.get("sockets")) or 1
        if cores is not None and threads is not None and threads < cores:
            cores = threads = None
        fields = {
            "cpu_model": model or None,
            "cpu_cores": cores,
            "cpu_threads": threads,
            "ram_installed_gb": _gb_ram(mem.get("total")),
        }
    storage: list[dict] | None = None
    if isinstance(disks, list):
        storage = []
        for disk in disks:
            size = _num(disk.get("size")) if isinstance(disk, dict) else None
            if size is None or size <= 0:
                continue
            storage.append(
                {
                    "device": str(disk.get("devpath") or "disk")[:80],
                    "kind": _disk_kind(disk),
                    "size_gb": round(size / 1e9, 1),
                    "health": _disk_health(disk),
                }
            )
    if not any(v is not None for v in fields.values()) and storage is None:
        return None
    return {"fields": fields, "storage": storage}


def _guest_specs(kind: str, guest: dict) -> dict | None:
    cpus = _int(guest.get("cpus"))
    fields = {
        "cpu_cores": cpus,
        "cpu_threads": cpus,
        "ram_installed_gb": _gb_ram(guest.get("maxmem")),
    }
    size = _num(guest.get("maxdisk"))
    storage: list[dict] = []
    if size is not None and size > 0:
        device = "rootfs" if kind == "lxc" else "disk"
        storage.append(
            {
                "device": device,
                "kind": "other",
                "size_gb": round(size / 1e9, 1),
                "health": "unknown",
            }
        )
    if not any(v is not None for v in fields.values()) and not storage:
        return None
    return {"fields": fields, "storage": storage}


def specs_for(item: PveItem) -> dict | None:
    """The `{"fields", "storage"}` payload stored for one item, or None when it has no specs."""
    return item.specs


async def fetch_inventory(
    base_url: str,
    token_id: str,
    secret: str,
    verify_tls: bool = True,
    transport: httpx.AsyncBaseTransport | None = None,
) -> list[PveItem]:
    base = base_url.rstrip("/")
    headers = {"Authorization": f"PVEAPIToken={token_id}={secret}"}

    async with httpx.AsyncClient(
        base_url=f"{base}/api2/json",
        headers=headers,
        timeout=TIMEOUT,
        verify=verify_tls,
        transport=transport,
    ) as client:

        async def get(path: str) -> Any:
            res = await client.get(path)
            if res.status_code in (401, 403):
                raise ProxmoxError(f"Proxmox rejected the token (HTTP {res.status_code})")
            res.raise_for_status()
            return res.json().get("data")

        async def best_effort(path: str) -> Any:
            try:
                return await get(path)
            except ProxmoxError:
                raise
            except (httpx.HTTPError, ValueError, AttributeError):
                return None

        try:
            try:
                status = await get("/cluster/status")
            except ProxmoxError:
                raise
            except (httpx.HTTPError, ValueError, AttributeError):
                status = None
            ips = {
                e.get("name"): str(e.get("ip") or "")
                for e in status or []
                if isinstance(e, dict) and e.get("type") == "node"
            }
            try:
                nodes = await get("/nodes")
            except httpx.HTTPStatusError as exc:
                raise ProxmoxError(f"Proxmox returned HTTP {exc.response.status_code}") from None
            items: list[PveItem] = []
            for entry in nodes or []:
                node = entry["node"]
                node_key = f"pve:{node}"
                host_specs = _host_specs(
                    await best_effort(f"/nodes/{node}/status"),
                    await best_effort(f"/nodes/{node}/disks/list"),
                )
                items.append(
                    PveItem(
                        key=node_key,
                        kind="node",
                        name=node,
                        ip=ips.get(node, ""),
                        vmid=None,
                        pve_node=node,
                        parent_key=None,
                        status=str(entry.get("status") or ""),
                        cpus=entry.get("maxcpu"),
                        maxmem=entry.get("maxmem"),
                        specs=host_specs,
                    )
                )
                for kind in ("qemu", "lxc"):
                    for guest in await best_effort(f"/nodes/{node}/{kind}") or []:
                        if guest.get("template") == 1:
                            continue
                        vmid = int(guest["vmid"])
                        if kind == "lxc":
                            ip = _lxc_ip(await best_effort(f"/nodes/{node}/lxc/{vmid}/interfaces"))
                        else:
                            ip = _qemu_ip(
                                await best_effort(
                                    f"/nodes/{node}/qemu/{vmid}/agent/network-get-interfaces"
                                )
                            )
                        items.append(
                            PveItem(
                                key=f"{node_key}/{vmid}",
                                kind=kind,
                                name=str(guest.get("name") or vmid),
                                ip=ip,
                                vmid=vmid,
                                pve_node=node,
                                parent_key=node_key,
                                status=str(guest.get("status") or ""),
                                cpus=guest.get("cpus"),
                                maxmem=guest.get("maxmem"),
                                specs=_guest_specs(kind, guest),
                            )
                        )
            return items
        except httpx.HTTPError:
            raise ProxmoxError(f"could not reach {base_url}") from None


def store_items(session: Session, items: list[PveItem]) -> tuple[int, int, int]:
    """Returns (created, updated, specs_updated)."""
    existing: dict[Any, DiscoveredHost] = {}
    accepted: dict[Any, DiscoveredHost] = {}
    for h in session.scalars(select(DiscoveredHost).where(DiscoveredHost.source == "proxmox")):
        key = (h.meta_json.get("proxmox") or {}).get("key")
        if h.status == "pending":
            existing[key] = h
        elif h.status == "accepted" and h.node_id is not None:
            accepted[key] = h
    created = updated = specs_updated = 0
    for item in items:
        meta = {
            "proxmox": {
                "key": item.key,
                "kind": item.kind,
                "vmid": item.vmid,
                "pve_node": item.pve_node,
                "parent_key": item.parent_key,
                "status": item.status,
                "cpus": item.cpus,
                "maxmem": item.maxmem,
                "specs": specs_for(item),
            }
        }
        known = accepted.get(item.key)
        if known is not None and session.get(Node, known.node_id) is not None:
            known.meta_json = meta
            specs = specs_for(item)
            if specs:
                apply_specs(
                    session,
                    known.node_id,
                    specs["fields"],
                    specs["storage"],
                    None,
                    SpecSource.proxmox,
                )
                specs_updated += 1
            continue
        host = existing.get(item.key)
        if host is None:
            host = DiscoveredHost(source="proxmox", mac="", vendor="")
            session.add(host)
            existing[item.key] = host
            created += 1
        else:
            updated += 1
        host.ip = item.ip
        host.hostname = item.name
        host.suggested_type = SUGGESTED[item.kind]
        host.open_ports = []
        host.meta_json = meta
    session.flush()
    return created, updated, specs_updated
