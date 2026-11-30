"""Cloudflare Tunnel state, read from cloudflared's metrics server.

The tunnel token is only used to tell whether a tunnel is configured; it is never
sent anywhere, returned, or included in error text.
"""

from datetime import UTC, datetime
from typing import Literal
from urllib.parse import urlsplit

import httpx
from pydantic import BaseModel

from gridhaven.config import Settings

TunnelStateName = Literal["not_configured", "unknown", "connected", "disconnected", "unreachable"]

HA_METRIC = "cloudflared_tunnel_ha_connections"


class TunnelStatus(BaseModel):
    configured: bool
    state: TunnelStateName
    connections: int | None = None
    metrics_url: str | None = None
    detail: str | None = None
    checked_at: datetime


def _safe_origin(url: str) -> str | None:
    """Scheme, host and port only: no userinfo, path or query."""
    try:
        parts = urlsplit(url)
        if not parts.scheme or not parts.hostname:
            return None
        host = f"[{parts.hostname}]" if ":" in parts.hostname else parts.hostname
        port = f":{parts.port}" if parts.port else ""
        return f"{parts.scheme}://{host}{port}"
    except ValueError:
        return None


def _parse_ha_connections(text: str) -> int | None:
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        name, _, rest = line.partition(" ")
        if name.split("{", 1)[0] != HA_METRIC:
            continue
        try:
            return int(float(rest.split()[-1]))
        except (ValueError, IndexError):
            return None
    return None


def _state(connections: int) -> TunnelStateName:
    return "connected" if connections > 0 else "disconnected"


async def tunnel_status(settings: Settings) -> TunnelStatus:
    now = datetime.now(UTC)
    url = settings.tunnel_metrics_url.strip().rstrip("/")
    configured = bool(settings.cf_tunnel_token) or bool(url)
    if not url:
        if not configured:
            return TunnelStatus(configured=False, state="not_configured", checked_at=now)
        return TunnelStatus(
            configured=True,
            state="unknown",
            detail="Set GRIDHAVEN_TUNNEL_METRICS_URL to read tunnel state",
            checked_at=now,
        )

    def out(state: TunnelStateName, connections: int | None = None, detail: str | None = None):
        return TunnelStatus(
            configured=True,
            state=state,
            connections=connections,
            metrics_url=_safe_origin(url),
            detail=detail,
            checked_at=datetime.now(UTC),
        )

    try:
        async with httpx.AsyncClient(timeout=settings.tunnel_timeout_s) as http:
            res = await http.get(f"{url}/ready")
            if res.status_code == 404:
                res = await http.get(f"{url}/metrics")
                if res.status_code != 200:
                    return out("unreachable", detail=f"HTTP {res.status_code}")
                n = _parse_ha_connections(res.text)
                if n is None:
                    return out("unreachable", detail="Metric not found")
                return out(_state(n), n)
            if res.status_code == 503:
                return out("disconnected", 0)
            if res.status_code != 200:
                return out("unreachable", detail=f"HTTP {res.status_code}")
            try:
                n = int(res.json().get("readyConnections", 0))
            except (ValueError, TypeError, AttributeError):
                return out("unreachable", detail="Invalid response")
            return out(_state(n), n)
    except httpx.HTTPError as e:
        return out("unreachable", detail=type(e).__name__)
    except ValueError:
        return out("unreachable", detail="Invalid URL")
