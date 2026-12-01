"""Message senders. The registry maps a target kind to its sender so new kinds plug in."""

import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any

import httpx

from gridhaven.models import AlertKind

alert_log = logging.getLogger("gridhaven.alerts")

TIMEOUT_S = 10.0
# Tests swap in an httpx.MockTransport here.
HTTP_TRANSPORT: httpx.AsyncBaseTransport | None = None


class SendError(Exception):
    """A send failed; the message is safe to store and show (never contains the secret)."""


@dataclass
class Outgoing:
    event: str
    text: str
    alert_id: int | None
    check_id: int | None
    node: str | None
    state: str
    at: str


Sender = Callable[[dict[str, Any], dict[str, Any], Outgoing], Awaitable[None]]


async def send_log(config: dict[str, Any], secret: dict[str, Any], msg: Outgoing) -> None:
    alert_log.warning("%s", msg.text)


async def send_webhook(config: dict[str, Any], secret: dict[str, Any], msg: Outgoing) -> None:
    url = secret.get("url")
    if not isinstance(url, str) or not url:
        raise SendError("webhook has no URL")
    body = {
        "event": msg.event,
        "text": msg.text,
        "alert_id": msg.alert_id,
        "check_id": msg.check_id,
        "node": msg.node,
        "state": msg.state,
        "at": msg.at,
    }
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT_S, transport=HTTP_TRANSPORT) as client:
            res = await client.post(url, json=body)
    except httpx.TimeoutException as exc:
        raise SendError("request timed out") from exc
    except httpx.HTTPError as exc:
        # The exception text can carry the URL, which is a secret.
        raise SendError(f"request failed: {type(exc).__name__}") from exc
    if res.status_code >= 400:
        raise SendError(f"webhook answered HTTP {res.status_code}")


SENDERS: dict[AlertKind, Sender] = {
    AlertKind.log: send_log,
    AlertKind.webhook: send_webhook,
}
