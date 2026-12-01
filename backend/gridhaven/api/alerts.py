import json
import re
from typing import Annotated, Any, Literal

from fastapi import APIRouter, HTTPException, Query, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from gridhaven import crypto
from gridhaven.alerts import senders
from gridhaven.alerts.dispatch import deliver
from gridhaven.alerts.engine import aware as _aware
from gridhaven.alerts.rules import master_enabled
from gridhaven.api.deps import SessionDep, get_or_404, unprocessable
from gridhaven.config import get_settings
from gridhaven.db import utcnow
from gridhaven.models import (
    Alert,
    AlertKind,
    AlertMessage,
    AlertMessageKind,
    AlertMessageStatus,
    AlertState,
    AlertTarget,
    Check,
    Node,
)
from gridhaven.schemas.alert import (
    KIND_RULES,
    AlertDetail,
    AlertMessageRead,
    AlertRow,
    AlertSummary,
    AlertTargetCreate,
    AlertTargetRead,
    AlertTargetTest,
    AlertTargetUpdate,
    TargetSecret,
)

router = APIRouter(tags=["alerts"])


def _read(target: AlertTarget) -> AlertTargetRead:
    return AlertTargetRead(
        id=target.id,
        name=target.name,
        kind=target.kind,
        enabled=target.enabled,
        config=target.config or {},
        secret_set=bool(target.secret),
        created_at=target.created_at,
    )


_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_TLS = ("starttls", "ssl", "none")


def _is_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _http_url(value: Any, field: str) -> str:
    if not isinstance(value, str) or not value.lower().startswith(("http://", "https://")):
        raise unprocessable(f"{field} must start with http:// or https://")
    return value


def _validate_config(kind: AlertKind, config: dict[str, Any]) -> dict[str, Any]:
    """Check a target's plain config for its kind and fill defaults. Log and webhook are free."""
    rule = KIND_RULES.get(kind)
    if rule is None:
        return config
    allowed = {*rule.config_required, *rule.config_optional}
    for key in config:
        if key not in allowed:
            raise unprocessable(f"config.{key} is not used by {kind.value} targets")
    for key in rule.config_required:
        if config.get(key) in (None, "", []):
            if not (kind == AlertKind.ntfy and key == "server"):
                raise unprocessable(f"config.{key} is required for {kind.value} targets")
    out = {k: v for k, v in config.items() if v is not None}
    for key in ("username", "chat_id", "topic", "host", "from_addr"):
        if key in out and (not isinstance(out[key], str) or not out[key].strip()):
            raise unprocessable(f"config.{key} must be a non-empty string")
    if kind == AlertKind.ntfy:
        out["server"] = _http_url(out.get("server") or "https://ntfy.sh", "config.server")
    if kind == AlertKind.gotify:
        out["server"] = _http_url(out.get("server"), "config.server")
    if kind in (AlertKind.ntfy, AlertKind.gotify) and "priority" in out:
        low, high = (1, 5) if kind == AlertKind.ntfy else (0, 10)
        if not _is_int(out["priority"]) or not low <= out["priority"] <= high:
            raise unprocessable(f"config.priority must be a number from {low} to {high}")
    if kind == AlertKind.smtp:
        if not _is_int(out["port"]) or not 1 <= out["port"] <= 65535:
            raise unprocessable("config.port must be a number from 1 to 65535")
        if not _EMAIL.match(out["from_addr"]):
            raise unprocessable("config.from_addr must be an email address")
        addrs = out["to_addrs"]
        if (
            not isinstance(addrs, list)
            or not 1 <= len(addrs) <= 10
            or not all(isinstance(a, str) and _EMAIL.match(a) for a in addrs)
        ):
            raise unprocessable("config.to_addrs must be a list of 1 to 10 email addresses")
        out["tls"] = out.get("tls") or "starttls"
        if out["tls"] not in _TLS:
            raise unprocessable("config.tls must be starttls, ssl or none")
    return out


def _seal(
    kind: AlertKind, secret: TargetSecret | None, config: dict[str, Any] | None = None
) -> str | None:
    values = secret.model_dump(exclude_none=True) if secret is not None else {}
    if kind == AlertKind.webhook:
        if "url" not in values:
            raise unprocessable("webhook targets need a secret with a url")
        _http_url(values["url"], "secret.url")
    elif (rule := KIND_RULES.get(kind)) is not None:
        for key in values:
            if key not in (*rule.secret_required, *rule.secret_optional):
                raise unprocessable(f"secret.{key} is not used by {kind.value} targets")
        for key in rule.secret_required:
            if key not in values:
                raise unprocessable(f"secret.{key} is required for {kind.value} targets")
        if kind in (AlertKind.discord, AlertKind.slack):
            if not values["url"].lower().startswith("https://"):
                raise unprocessable("secret.url must start with https://")
    if not values:
        return None
    return crypto.encrypt(json.dumps(values))


def _name_taken(session: Session, name: str, own_id: int | None = None) -> None:
    stmt = select(AlertTarget.id).where(AlertTarget.name == name)
    found = session.scalars(stmt).first()
    if found is not None and found != own_id:
        raise HTTPException(status_code=409, detail="An alert target with that name exists")


@router.get("/alert-targets", response_model=list[AlertTargetRead])
def list_targets(session: SessionDep) -> list[AlertTargetRead]:
    return [_read(t) for t in session.scalars(select(AlertTarget).order_by(AlertTarget.id))]


@router.post("/alert-targets", response_model=AlertTargetRead, status_code=201)
def create_target(body: AlertTargetCreate, session: SessionDep) -> AlertTargetRead:
    _name_taken(session, body.name)
    config = _validate_config(body.kind, body.config)
    target = AlertTarget(
        name=body.name,
        kind=body.kind,
        enabled=body.enabled,
        config=config,
        secret=_seal(body.kind, body.secret, config),
    )
    session.add(target)
    session.commit()
    return _read(target)


@router.patch("/alert-targets/{target_id}", response_model=AlertTargetRead)
def update_target(target_id: int, body: AlertTargetUpdate, session: SessionDep) -> AlertTargetRead:
    target = get_or_404(session, AlertTarget, target_id)
    data = body.model_dump(exclude_unset=True, exclude={"secret"})
    if "name" in data:
        _name_taken(session, data["name"], target.id)
    if data.get("config") is None:
        data.pop("config", None)
    else:
        data["config"] = _validate_config(target.kind, data["config"])
    if body.secret is not None:
        target.secret = _seal(target.kind, body.secret, data.get("config", target.config))
    for key, value in data.items():
        setattr(target, key, value)
    session.commit()
    return _read(target)


@router.delete("/alert-targets/{target_id}", status_code=204)
def delete_target(target_id: int, session: SessionDep) -> Response:
    session.delete(get_or_404(session, AlertTarget, target_id))
    session.commit()
    return Response(status_code=204)


async def send_test_message(
    session: Session, target: AlertTarget, text: str | None = None
) -> AlertTargetTest:
    """Send one test message through a target and store it as an AlertMessage."""
    now = utcnow()
    message = AlertMessage(
        alert_id=None,
        target_id=target.id,
        kind=AlertMessageKind.test,
        status=AlertMessageStatus.pending,
        attempts=1,
        next_attempt_at=now,
        created_at=now,
    )
    try:
        await deliver(session, message, target, text)
    except senders.SendError as exc:
        message.status = AlertMessageStatus.failed
        message.last_error = str(exc)[:500]
        detail, status = str(exc), "failed"
    else:
        message.status = AlertMessageStatus.sent
        message.sent_at = now
        detail, status = "Test message sent", "sent"
    session.add(message)
    session.commit()
    return AlertTargetTest(
        status=status, detail=detail, target_id=target.id, target_name=target.name
    )


@router.post("/alert-targets/{target_id}/test", response_model=AlertTargetTest)
async def test_target(target_id: int, session: SessionDep) -> AlertTargetTest:
    return await send_test_message(session, get_or_404(session, AlertTarget, target_id))


def _check_label(check: Check) -> str:
    port = f":{check.port}" if check.port else ""
    return f"{check.kind.value} {check.target}{port}"


def _rows(session: Session, alerts: list[Alert]) -> list[AlertRow]:
    if not alerts:
        return []
    ids = [a.id for a in alerts]
    now = utcnow()
    folded = dict(
        session.execute(
            select(Alert.root_alert_id, func.count())
            .where(Alert.root_alert_id.in_(ids))
            .group_by(Alert.root_alert_id)
        ).all()
    )
    statuses: dict[int, set[AlertMessageStatus]] = {}
    for alert_id, status in session.execute(
        select(AlertMessage.alert_id, AlertMessage.status).where(AlertMessage.alert_id.in_(ids))
    ):
        statuses.setdefault(alert_id, set()).add(status)
    labels = {
        check.id: (check, node_label)
        for check, node_label in session.execute(
            select(Check, Node.label)
            .join(Node, Node.id == Check.node_id)
            .where(Check.id.in_({a.check_id for a in alerts}))
        )
    }
    nodes = dict(
        session.execute(
            select(Node.id, Node.label).where(Node.id.in_({a.node_id for a in alerts}))
        ).all()
    )
    out = []
    for a in alerts:
        seen = statuses.get(a.id, set())
        summary = next(
            (
                s
                for s in (
                    AlertMessageStatus.failed,
                    AlertMessageStatus.pending,
                    AlertMessageStatus.sent,
                    AlertMessageStatus.cancelled,
                )
                if s in seen
            ),
            None,
        )
        end = _aware(a.resolved_at) if a.resolved_at else now
        check = labels.get(a.check_id)
        out.append(
            AlertRow(
                id=a.id,
                check_id=a.check_id,
                node_id=a.node_id,
                node_label=nodes.get(a.node_id, ""),
                check_label=_check_label(check[0]) if check else "",
                state=a.state,
                opened_at=a.opened_at,
                resolved_at=a.resolved_at,
                duration_s=max(0, int((end - _aware(a.opened_at)).total_seconds())),
                root_alert_id=a.root_alert_id,
                folded_count=folded.get(a.id, 0),
                alert_count=a.alert_count,
                message_status=summary,
            )
        )
    return out


@router.get("/alerts/summary", response_model=AlertSummary)
def summary(session: SessionDep) -> AlertSummary:
    return AlertSummary(
        services_with_alerts=session.scalar(
            select(func.count()).select_from(Check).where(Check.alert_enabled.is_(True))
        )
        or 0,
        services_total=session.scalar(select(func.count()).select_from(Check)) or 0,
        open=session.scalar(
            select(func.count()).select_from(Alert).where(Alert.state == AlertState.open)
        )
        or 0,
        targets_enabled=session.scalar(
            select(func.count()).select_from(AlertTarget).where(AlertTarget.enabled.is_(True))
        )
        or 0,
        master_enabled=master_enabled(session, get_settings()),
    )


@router.get("/alerts", response_model=list[AlertRow])
def list_alerts(
    session: SessionDep,
    state: Literal["open", "resolved", "all"] = "open",
    limit: Annotated[int, Query(ge=1, le=1000)] = 100,
) -> list[AlertRow]:
    stmt = select(Alert)
    if state != "all":
        stmt = stmt.where(Alert.state == AlertState(state))
    stmt = stmt.order_by(
        Alert.root_alert_id.is_not(None), Alert.opened_at.desc(), Alert.id.desc()
    ).limit(limit)
    return _rows(session, list(session.scalars(stmt)))


@router.get("/alerts/{alert_id}", response_model=AlertDetail)
def get_alert(alert_id: int, session: SessionDep) -> AlertDetail:
    alert = get_or_404(session, Alert, alert_id)
    row = _rows(session, [alert])[0]
    children = list(
        session.scalars(select(Alert).where(Alert.root_alert_id == alert.id).order_by(Alert.id))
    )
    messages = [
        AlertMessageRead(
            id=m.id,
            target_name=name,
            kind=m.kind,
            status=m.status,
            attempts=m.attempts,
            last_error=m.last_error,
            sent_at=m.sent_at,
        )
        for m, name in session.execute(
            select(AlertMessage, AlertTarget.name)
            .join(AlertTarget, AlertTarget.id == AlertMessage.target_id)
            .where(AlertMessage.alert_id == alert.id)
            .order_by(AlertMessage.id)
        )
    ]
    return AlertDetail(**row.model_dump(), children=_rows(session, children), messages=messages)
