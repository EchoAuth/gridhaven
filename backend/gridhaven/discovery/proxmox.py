"""Read-only Proxmox VE inventory import. The token secret lives only in one request header."""

from dataclasses import dataclass
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from gridhaven.models import DiscoveredHost
from gridhaven.models.canvas import NodeType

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
                            )
                        )
            return items
        except httpx.HTTPError:
            raise ProxmoxError(f"could not reach {base_url}") from None


def store_items(session: Session, items: list[PveItem]) -> tuple[int, int]:
    existing = {
        (h.meta_json.get("proxmox") or {}).get("key"): h
        for h in session.scalars(
            select(DiscoveredHost).where(
                DiscoveredHost.source == "proxmox", DiscoveredHost.status == "pending"
            )
        )
    }
    created = updated = 0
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
            }
        }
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
    return created, updated
