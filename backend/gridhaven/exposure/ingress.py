"""Parse the ``ingress`` list of a cloudflared ``config.yml``. Pure: no database."""

from dataclasses import dataclass
from urllib.parse import urlsplit

import yaml

SCHEME_PROTOCOL = {"http": "http", "https": "https", "tcp": "tcp", "ssh": "tcp", "rdp": "tcp"}
DEFAULT_PORT = {"http": 80, "https": 443, "ssh": 22, "rdp": 3389}


class IngressError(ValueError):
    """The document is not a usable cloudflared config."""


@dataclass(frozen=True)
class IngressEntry:
    index: int
    hostname: str
    host: str  # service host: an IP or a name
    port: int | None
    protocol: str


@dataclass
class IngressParse:
    entries: list[IngressEntry]
    errors: list[tuple[int, str]]


def _service(index: int, hostname: str, service: object) -> IngressEntry | str:
    if not isinstance(service, str) or "://" not in service:
        return f"service {service!r} is not a URL"
    try:
        parts = urlsplit(service)
        port = parts.port
    except ValueError:
        return f"service {service!r} is not a valid URL"
    scheme = parts.scheme.lower()
    if scheme not in SCHEME_PROTOCOL or not parts.hostname:
        return f"service {service!r} is not supported"
    return IngressEntry(
        index=index,
        hostname=hostname,
        host=parts.hostname.lower(),
        port=port if port is not None else DEFAULT_PORT.get(scheme),
        protocol=SCHEME_PROTOCOL[scheme],
    )


def parse_ingress(content: str) -> IngressParse:
    try:
        doc = yaml.safe_load(content)
    except yaml.YAMLError as exc:
        raise IngressError("not valid YAML") from exc
    if not isinstance(doc, dict) or not isinstance(doc.get("ingress"), list):
        raise IngressError("expected a mapping with an ingress list")
    entries: list[IngressEntry] = []
    errors: list[tuple[int, str]] = []
    for index, item in enumerate(doc["ingress"]):
        if not isinstance(item, dict):
            errors.append((index, "entry is not a mapping"))
            continue
        hostname = item.get("hostname")
        if not hostname:
            continue  # the catch-all rule, for example http_status:404
        if not isinstance(hostname, str):
            errors.append((index, "hostname must be a string"))
            continue
        result = _service(index, hostname.strip().lower().rstrip("."), item.get("service"))
        if isinstance(result, str):
            errors.append((index, result))
        else:
            entries.append(result)
    return IngressParse(entries, errors)
