"""Message senders. The registry maps a target kind to its sender so new kinds plug in."""

import asyncio
import logging
import smtplib
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from email.message import EmailMessage
from typing import Any
from urllib.parse import quote

import httpx

from gridhaven.models import AlertKind

alert_log = logging.getLogger("gridhaven.alerts")

TIMEOUT_S = 10.0
# Tests swap in an httpx.MockTransport here.
HTTP_TRANSPORT: httpx.AsyncBaseTransport | None = None
# Tests swap in a fake SMTP class here.
SMTP_FACTORY: Callable[..., Any] = smtplib.SMTP
SMTP_SSL_FACTORY: Callable[..., Any] = smtplib.SMTP_SSL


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


async def _post(
    url: str,
    *,
    json: Any = None,
    content: str | None = None,
    headers: dict[str, str] | None = None,
    label: str,
) -> None:
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT_S, transport=HTTP_TRANSPORT) as client:
            res = await client.post(url, json=json, content=content, headers=headers)
    except httpx.TimeoutException as exc:
        raise SendError("request timed out") from exc
    except httpx.HTTPError as exc:
        # The exception text can carry the URL or token, which are secrets.
        raise SendError(f"request failed: {type(exc).__name__}") from exc
    if res.status_code >= 400:
        raise SendError(f"{label} answered HTTP {res.status_code}")


def _need(secret: dict[str, Any], field: str, label: str) -> str:
    value = secret.get(field)
    if not isinstance(value, str) or not value:
        raise SendError(f"{label} has no {field}")
    return value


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
    await _post(url, json=body, label="webhook")


async def send_discord(config: dict[str, Any], secret: dict[str, Any], msg: Outgoing) -> None:
    body: dict[str, Any] = {"content": msg.text}
    if config.get("username"):
        body["username"] = config["username"]
    await _post(_need(secret, "url", "discord"), json=body, label="discord")


async def send_slack(config: dict[str, Any], secret: dict[str, Any], msg: Outgoing) -> None:
    await _post(_need(secret, "url", "slack"), json={"text": msg.text}, label="slack")


async def send_telegram(config: dict[str, Any], secret: dict[str, Any], msg: Outgoing) -> None:
    token = _need(secret, "token", "telegram")
    chat_id = config.get("chat_id")
    if not chat_id:
        raise SendError("telegram has no chat_id")
    await _post(
        f"https://api.telegram.org/bot{token}/sendMessage",
        json={"chat_id": chat_id, "text": msg.text},
        label="telegram",
    )


async def send_ntfy(config: dict[str, Any], secret: dict[str, Any], msg: Outgoing) -> None:
    topic = config.get("topic")
    if not topic:
        raise SendError("ntfy has no topic")
    server = str(config.get("server") or "https://ntfy.sh").rstrip("/")
    headers = {"Title": "Gridhaven", "Priority": str(config.get("priority") or 3)}
    if secret.get("token"):
        headers["Authorization"] = f"Bearer {secret['token']}"
    await _post(
        f"{server}/{quote(str(topic), safe='')}", content=msg.text, headers=headers, label="ntfy"
    )


async def send_gotify(config: dict[str, Any], secret: dict[str, Any], msg: Outgoing) -> None:
    token = _need(secret, "token", "gotify")
    server = str(config.get("server") or "").rstrip("/")
    if not server:
        raise SendError("gotify has no server")
    priority = config.get("priority")
    await _post(
        f"{server}/message",
        json={
            "title": "Gridhaven",
            "message": msg.text,
            "priority": 5 if priority is None else priority,
        },
        headers={"X-Gotify-Key": token},
        label="gotify",
    )


def _smtp_send(config: dict[str, Any], secret: dict[str, Any], msg: Outgoing) -> None:
    mail = EmailMessage()
    mail["From"] = config["from_addr"]
    mail["To"] = ", ".join(config["to_addrs"])
    first = msg.text.splitlines()[0] if msg.text else ""
    mail["Subject"] = f"Gridhaven: {first}"
    mail.set_content(msg.text)
    tls = config.get("tls") or "starttls"
    factory = SMTP_SSL_FACTORY if tls == "ssl" else SMTP_FACTORY
    with factory(config["host"], int(config["port"]), timeout=TIMEOUT_S) as smtp:
        if tls == "starttls":
            smtp.starttls()
        if secret.get("password"):
            smtp.login(config.get("username") or config["from_addr"], secret["password"])
        smtp.send_message(mail)


async def send_smtp(config: dict[str, Any], secret: dict[str, Any], msg: Outgoing) -> None:
    try:
        await asyncio.to_thread(_smtp_send, config, secret, msg)
    except (smtplib.SMTPException, OSError) as exc:
        raise SendError(f"smtp failed: {type(exc).__name__}") from exc
    except (KeyError, TypeError, ValueError) as exc:
        raise SendError("smtp config is incomplete") from exc


SENDERS: dict[AlertKind, Sender] = {
    AlertKind.log: send_log,
    AlertKind.webhook: send_webhook,
    AlertKind.discord: send_discord,
    AlertKind.slack: send_slack,
    AlertKind.telegram: send_telegram,
    AlertKind.ntfy: send_ntfy,
    AlertKind.gotify: send_gotify,
    AlertKind.smtp: send_smtp,
}
