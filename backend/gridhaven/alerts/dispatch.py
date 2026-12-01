"""Send due outbox messages with retry and backoff."""

import json
import logging
from collections.abc import Callable
from contextlib import AbstractContextManager
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from gridhaven import crypto
from gridhaven.alerts.engine import aware
from gridhaven.alerts.rules import master_enabled
from gridhaven.alerts.senders import SENDERS, Outgoing, SendError
from gridhaven.config import Settings
from gridhaven.db import utcnow
from gridhaven.models import (
    Alert,
    AlertMessage,
    AlertMessageKind,
    AlertMessageStatus,
    AlertState,
    AlertTarget,
    Check,
    Node,
)

log = logging.getLogger(__name__)

BACKOFF_S = 30
BATCH = 100

SessionFactory = Callable[[], AbstractContextManager[Session]]


def _human(seconds: float) -> str:
    seconds = max(0, int(seconds))
    if seconds < 90:
        return f"{seconds}s"
    minutes = seconds // 60
    if minutes < 90:
        return f"{minutes}m"
    hours, rest = divmod(minutes, 60)
    if hours < 48:
        return f"{hours}h {rest}m" if rest else f"{hours}h"
    return f"{hours // 24}d {hours % 24}h"


def _subject(session: Session, alert: Alert) -> tuple[str, Check | None]:
    check = session.get(Check, alert.check_id)
    node = session.get(Node, alert.node_id)
    label = node.label if node is not None else f"node {alert.node_id}"
    if check is None:
        return label, None
    return f"{label} {check.kind.value} {check.target}", check


def build_text(session: Session, message: AlertMessage, target: AlertTarget) -> Outgoing:
    now = utcnow().isoformat()
    if message.alert_id is None:
        return Outgoing(
            "test", f"TEST: Gridhaven alert target {target.name}", None, None, None, "test", now
        )
    alert = session.get(Alert, message.alert_id)
    if alert is None:
        raise SendError("alert no longer exists")
    subject, check = _subject(session, alert)
    node = session.get(Node, alert.node_id)
    node_label = node.label if node is not None else None
    if message.kind == AlertMessageKind.recovery:
        end = aware(alert.resolved_at) if alert.resolved_at else utcnow()
        text = (
            f"RECOVERED: {subject} after {_human((end - aware(alert.opened_at)).total_seconds())}"
        )
        return Outgoing("recovery", text, alert.id, alert.check_id, node_label, "up", now)
    text = f"DOWN: {subject}"
    names = [
        n
        for n in session.scalars(
            select(Node.label)
            .join(Alert, Alert.node_id == Node.id)
            .where(Alert.root_alert_id == alert.id)
            .order_by(Node.label, Alert.id)
        )
    ]
    if names:
        noun = "service" if len(names) == 1 else "services"
        text += f" + {len(names)} dependent {noun}: {', '.join(names)}"
    state = "down" if alert.state == AlertState.open else "up"
    return Outgoing("down", text, alert.id, alert.check_id, node_label, state, now)


def secret_of(target: AlertTarget) -> dict:
    if not target.secret:
        return {}
    try:
        data = json.loads(crypto.decrypt(target.secret))
    except (crypto.CredentialError, ValueError) as exc:
        raise SendError("stored secret cannot be read") from exc
    return data if isinstance(data, dict) else {}


async def deliver(
    session: Session, message: AlertMessage, target: AlertTarget, text: str | None = None
) -> None:
    """Send one message through its target's sender; raises SendError on failure."""
    sender = SENDERS.get(target.kind)
    if sender is None:
        raise SendError(f"no sender for {target.kind.value}")
    if text is not None:
        out = Outgoing("test", text, None, None, None, "test", utcnow().isoformat())
    else:
        out = build_text(session, message, target)
    await sender(target.config or {}, secret_of(target), out)


async def dispatch_due(session_factory: SessionFactory, now: datetime, settings: Settings) -> int:
    with session_factory() as session:
        if not master_enabled(session, settings):
            return 0
        ids = list(
            session.scalars(
                select(AlertMessage.id)
                .where(
                    AlertMessage.status == AlertMessageStatus.pending,
                    AlertMessage.next_attempt_at <= now,
                )
                .order_by(AlertMessage.next_attempt_at, AlertMessage.id)
                .limit(BATCH)
            )
        )
    done = 0
    for message_id in ids:
        with session_factory() as session:
            message = session.get(AlertMessage, message_id)
            if message is None or message.status != AlertMessageStatus.pending:
                continue
            target = session.get(AlertTarget, message.target_id)
            if target is None or not target.enabled:
                message.status = AlertMessageStatus.cancelled
                message.last_error = "target disabled"
                session.commit()
                continue
            message.attempts += 1
            try:
                await deliver(session, message, target)
            except SendError as exc:
                message.last_error = str(exc)[:500]
                if message.attempts >= settings.alert_max_attempts:
                    message.status = AlertMessageStatus.failed
                else:
                    message.next_attempt_at = now + timedelta(
                        seconds=BACKOFF_S * 2 ** (message.attempts - 1)
                    )
            except Exception:
                log.exception("alert message %s failed unexpectedly", message_id)
                message.last_error = "unexpected error"
                message.status = AlertMessageStatus.failed
            else:
                message.status = AlertMessageStatus.sent
                message.sent_at = now
                message.last_error = ""
            session.commit()
            done += 1
    return done
