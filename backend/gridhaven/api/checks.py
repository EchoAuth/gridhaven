from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Query, Response
from pydantic import ValidationError
from sqlalchemy import func, select

from gridhaven.api.alerts import send_test_message
from gridhaven.api.deps import SessionDep, get_or_404, unprocessable
from gridhaven.checks.scheduler import run_check
from gridhaven.models import AlertTarget, Canvas, Check, CheckKind, CheckResult, CheckState, Node
from gridhaven.schemas import (
    CheckCreate,
    CheckRead,
    CheckResultRead,
    CheckUpdate,
    NodeStatus,
)
from gridhaven.schemas.alert import AlertTargetTest

router = APIRouter(tags=["checks"])

_FIELDS = tuple(CheckCreate.model_fields)
_AGENT_PATCHABLE = frozenset(f for f in _FIELDS if f.startswith("alert_")) | {"enabled"}


def _check_targets(session: SessionDep, ids: list[int] | None) -> None:
    if not ids:
        return
    found = set(session.scalars(select(AlertTarget.id).where(AlertTarget.id.in_(ids))))
    missing = sorted(set(ids) - found)
    if missing:
        raise unprocessable(f"unknown alert target ids: {missing}")


@router.get("/nodes/{node_id}/checks", response_model=list[CheckRead])
def list_checks(node_id: int, session: SessionDep) -> list[Check]:
    get_or_404(session, Node, node_id)
    return list(session.scalars(select(Check).where(Check.node_id == node_id).order_by(Check.id)))


@router.post("/nodes/{node_id}/checks", response_model=CheckRead, status_code=201)
def create_check(node_id: int, body: CheckCreate, session: SessionDep) -> Check:
    get_or_404(session, Node, node_id)
    _check_targets(session, body.alert_target_ids)
    check = Check(node_id=node_id, **body.model_dump())
    session.add(check)
    session.commit()
    return check


@router.get("/checks/{check_id}", response_model=CheckRead)
def get_check(check_id: int, session: SessionDep) -> Check:
    return get_or_404(session, Check, check_id)


@router.patch("/checks/{check_id}", response_model=CheckRead)
def update_check(check_id: int, body: CheckUpdate, session: SessionDep) -> Check:
    check = get_or_404(session, Check, check_id)
    data = body.model_dump(exclude_unset=True)
    if check.source == "agent":
        if set(data) - _AGENT_PATCHABLE:
            raise unprocessable("agent checks only accept alert and enabled changes")
    elif check.kind == CheckKind.agent:
        if any(
            k in data
            for k in (
                "kind",
                "target",
                "port",
                "expect_status",
                "keyword",
                "interval_s",
                "timeout_s",
            )
        ):
            raise unprocessable("agent heartbeat checks only accept alert and enabled changes")
    else:
        merged = {name: getattr(check, name) for name in _FIELDS} | data
        try:
            CheckCreate.model_validate(merged)
        except ValidationError as exc:
            raise unprocessable("; ".join(e["msg"] for e in exc.errors())) from exc
    _check_targets(session, data.get("alert_target_ids"))
    for key, value in data.items():
        setattr(check, key, value)
    session.commit()
    return check


@router.delete("/checks/{check_id}", status_code=204)
def delete_check(check_id: int, session: SessionDep) -> Response:
    session.delete(get_or_404(session, Check, check_id))
    session.commit()
    return Response(status_code=204)


@router.post("/checks/{check_id}/run", response_model=CheckResultRead)
async def run_now(check_id: int, session: SessionDep) -> CheckResult:
    check = get_or_404(session, Check, check_id)
    if check.source == "agent" and check.kind != CheckKind.agent:
        raise unprocessable("agent checks are run by the agent")
    if check.kind == CheckKind.agent:
        raise unprocessable("agent heartbeats are set by the agent's reports, not run")
    return await run_check(session, check)


@router.get("/checks/{check_id}/results", response_model=list[CheckResultRead])
def list_results(
    check_id: int,
    session: SessionDep,
    limit: Annotated[int, Query(ge=1, le=1000)] = 100,
    since: datetime | None = None,
) -> list[CheckResult]:
    get_or_404(session, Check, check_id)
    stmt = select(CheckResult).where(CheckResult.check_id == check_id)
    if since is not None:
        stmt = stmt.where(CheckResult.at >= since)
    return list(
        session.scalars(stmt.order_by(CheckResult.at.desc(), CheckResult.id.desc()).limit(limit))
    )


@router.get("/canvases/{canvas_id}/status", response_model=list[NodeStatus])
def canvas_status(canvas_id: int, session: SessionDep) -> list[NodeStatus]:
    get_or_404(session, Canvas, canvas_id)
    rows = session.execute(
        select(Check.node_id, Check.last_state)
        .join(Node, Node.id == Check.node_id)
        .where(Node.canvas_id == canvas_id, Check.enabled.is_(True))
        .order_by(Check.node_id)
    ).all()
    states: dict[int, list[CheckState]] = {}
    for node_id, state in rows:
        states.setdefault(node_id, []).append(state)
    last_seen = dict(
        session.execute(
            select(Check.node_id, func.max(CheckResult.at))
            .join(Node, Node.id == Check.node_id)
            .join(CheckResult, CheckResult.check_id == Check.id)
            .where(
                Node.canvas_id == canvas_id,
                Check.enabled.is_(True),
                CheckResult.state == CheckState.up,
            )
            .group_by(Check.node_id)
        ).all()
    )
    changed = dict(
        session.execute(
            select(Check.node_id, func.max(Check.last_change_at))
            .join(Node, Node.id == Check.node_id)
            .where(Node.canvas_id == canvas_id, Check.enabled.is_(True))
            .group_by(Check.node_id)
        ).all()
    )
    out = []
    for node_id, items in states.items():
        if CheckState.down in items:
            state = CheckState.down
        elif CheckState.unknown in items:
            state = CheckState.unknown
        else:
            state = CheckState.up
        out.append(
            NodeStatus(
                node_id=node_id,
                state=state,
                checks=len(items),
                last_seen=last_seen.get(node_id),
                last_change_at=changed.get(node_id),
            )
        )
    return out


@router.post("/checks/{check_id}/alert-test", response_model=list[AlertTargetTest])
async def alert_test(check_id: int, session: SessionDep) -> list[AlertTargetTest]:
    check = get_or_404(session, Check, check_id)
    stmt = select(AlertTarget).order_by(AlertTarget.id)
    if check.alert_target_ids:
        stmt = stmt.where(AlertTarget.id.in_(check.alert_target_ids))
    else:
        stmt = stmt.where(AlertTarget.enabled.is_(True))
    targets = list(session.scalars(stmt))
    if not targets:
        raise unprocessable("no alert targets configured")
    node = session.get(Node, check.node_id)
    label = node.label if node is not None else f"node {check.node_id}"
    results = []
    for target in targets:
        text = f"TEST: Gridhaven alert for {label} {check.kind.value} {check.target}"
        results.append(await send_test_message(session, target, text))
    return results
