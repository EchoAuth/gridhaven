"""Compute the review flags of an exposure. Pure: no database."""

ADMIN_PORTS = frozenset({22, 23, 3389, 5900, 8006, 9090, 2375, 2376})
ADMIN_PREFIXES = ("ssh.", "pve.", "proxmox.")


def host_under(host: str, domain: str) -> bool:
    host = host.lower().rstrip(".")
    return host == domain or host.endswith("." + domain)


def compute_flags(
    *,
    kind: str,
    hostname: str,
    external_port: int | None,
    internal_port: int | None,
    node_id: int | None,
    intended: bool,
    domains: list[str],
) -> list[str]:
    flags: list[str] = []
    if not intended:
        flags.append("unintended")
    if node_id is None:
        flags.append("no_target")
    host = hostname.lower()
    if (
        external_port in ADMIN_PORTS
        or internal_port in ADMIN_PORTS
        or host.startswith(ADMIN_PREFIXES)
    ):
        flags.append("admin_port")
    if kind == "tunnel" and not any(host_under(host, d) for d in domains):
        flags.append("unknown_domain")
    return flags
