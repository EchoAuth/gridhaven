"""Alert extras: bulk switch, rules, master switch and the YAML export."""

from typing import Any

import yaml
from fastapi import APIRouter, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from gridhaven.alerts.rules import MASTER_KEY, master_enabled, master_row, node_tags
from gridhaven.api.deps import SessionDep, get_or_404, unprocessable
from gridhaven.config import get_settings
from gridhaven.models import (
    AlertRule,
    AlertRuleScope,
    AlertTarget,
    Check,
    Node,
    Setting,
    Zone,
)
from gridhaven.schemas.alert import (
    AlertBulkResult,
    AlertBulkSwitch,
    AlertMaster,
    AlertMasterSet,
    AlertRuleCreate,
    AlertRuleRead,
    AlertRuleUpdate,
)

router = APIRouter(tags=["alerts"])


def _check_label(check: Check) -> str:
    port = f":{check.port}" if check.port else ""
    return f"{check.kind.value} {check.target}{port}"


@router.post("/checks/alert-switch", response_model=AlertBulkResult)
def alert_switch(body: AlertBulkSwitch, session: SessionDep) -> AlertBulkResult:
    chosen = [name for name in ("check_ids", "zone_id", "tag") if getattr(body, name) is not None]
    if len(chosen) != 1:
        raise unprocessable("Give exactly one of check_ids, zone_id or tag")
    stmt = select(Check, Node).join(Node, Node.id == Check.node_id).order_by(Check.id)
    if body.canvas_id is not None:
        stmt = stmt.where(Node.canvas_id == body.canvas_id)
    if body.check_ids is not None:
        ids = set(body.check_ids)
        found = set(session.scalars(select(Check.id).where(Check.id.in_(ids))))
        if found != ids:
            raise unprocessable(f"unknown check ids: {sorted(ids - found)}")
        stmt = stmt.where(Check.id.in_(ids))
    elif body.zone_id is not None:
        if session.get(Zone, body.zone_id) is None:
            raise unprocessable(f"unknown zone {body.zone_id}")
        stmt = stmt.where(Node.zone_id == body.zone_id)
    rows = list(session.execute(stmt))
    if body.tag is not None:
        wanted = body.tag.lower()
        rows = [(c, n) for c, n in rows if wanted in node_tags(n)]
    for check, _node in rows:
        check.alert_enabled = body.enabled
    session.commit()
    return AlertBulkResult(updated=len(rows), check_ids=[c.id for c, _ in rows])


def _validate_rule(session: Session, data: dict[str, Any]) -> dict[str, Any]:
    scope = data["scope"]
    zone_id, tag, check_id = data.get("zone_id"), data.get("tag"), data.get("check_id")
    if isinstance(tag, str):
        tag = tag.strip().lower() or None
    wants = {
        AlertRuleScope.zone: "zone_id",
        AlertRuleScope.tag: "tag",
        AlertRuleScope.service: "check_id",
    }
    given = {"zone_id": zone_id, "tag": tag, "check_id": check_id}
    for field, value in given.items():
        if wants.get(scope) == field:
            if value is None:
                raise unprocessable(f"A {scope.value} rule needs {field}")
        elif value is not None:
            raise unprocessable(f"{field} is not used by {scope.value} rules")
    if zone_id is not None and session.get(Zone, zone_id) is None:
        raise unprocessable(f"unknown zone {zone_id}")
    if check_id is not None and session.get(Check, check_id) is None:
        raise unprocessable(f"unknown check {check_id}")
    ids = data.get("target_ids")
    if ids:
        found = set(session.scalars(select(AlertTarget.id).where(AlertTarget.id.in_(ids))))
        if set(ids) - found:
            raise unprocessable(f"unknown alert target ids: {sorted(set(ids) - found)}")
    return data | {"tag": tag, "target_ids": sorted(set(ids)) if ids is not None else None}


def _name_taken(session: Session, name: str, own_id: int | None = None) -> None:
    found = session.scalars(select(AlertRule.id).where(AlertRule.name == name)).first()
    if found is not None and found != own_id:
        raise HTTPException(status_code=409, detail="An alert rule with that name exists")


@router.get("/alert-rules", response_model=list[AlertRuleRead])
def list_rules(session: SessionDep) -> list[AlertRule]:
    return list(session.scalars(select(AlertRule).order_by(AlertRule.id)))


@router.post("/alert-rules", response_model=AlertRuleRead, status_code=201)
def create_rule(body: AlertRuleCreate, session: SessionDep) -> AlertRule:
    data = _validate_rule(session, body.model_dump())
    _name_taken(session, data["name"])
    rule = AlertRule(**data)
    session.add(rule)
    session.commit()
    return rule


@router.patch("/alert-rules/{rule_id}", response_model=AlertRuleRead)
def update_rule(rule_id: int, body: AlertRuleUpdate, session: SessionDep) -> AlertRule:
    rule = get_or_404(session, AlertRule, rule_id)
    fields = ("name", "enabled", "scope", "zone_id", "tag", "check_id", "target_ids")
    merged = {f: getattr(rule, f) for f in fields} | body.model_dump(exclude_unset=True)
    data = _validate_rule(session, merged)
    _name_taken(session, data["name"], rule.id)
    for key in fields:
        setattr(rule, key, data[key])
    session.commit()
    return rule


@router.delete("/alert-rules/{rule_id}", status_code=204)
def delete_rule(rule_id: int, session: SessionDep) -> Response:
    session.delete(get_or_404(session, AlertRule, rule_id))
    session.commit()
    return Response(status_code=204)


def _master(session: Session) -> AlertMaster:
    source = "setting" if master_row(session) is not None else "env"
    return AlertMaster(enabled=master_enabled(session, get_settings()), source=source)


@router.get("/alerts/master", response_model=AlertMaster)
def get_master(session: SessionDep) -> AlertMaster:
    return _master(session)


@router.put("/alerts/master", response_model=AlertMaster)
def set_master(body: AlertMasterSet, session: SessionDep) -> AlertMaster:
    row = session.get(Setting, MASTER_KEY)
    if row is None:
        session.add(Setting(key=MASTER_KEY, value_json=body.enabled))
    else:
        row.value_json = body.enabled
    session.commit()
    return _master(session)


@router.get("/alerts/export.yaml")
def export_yaml(session: SessionDep) -> Response:
    targets = list(session.scalars(select(AlertTarget).order_by(AlertTarget.id)))
    names = {t.id: t.name for t in targets}
    zones = dict(session.execute(select(Zone.id, Zone.name)).all())
    checks = {c.id: c for c in session.scalars(select(Check))}

    def target_names(ids: list[int] | None) -> list[str] | None:
        return None if ids is None else [names[i] for i in ids if i in names]

    rules = []
    for r in session.scalars(select(AlertRule).order_by(AlertRule.id)):
        check = checks.get(r.check_id) if r.check_id is not None else None
        rules.append(
            {
                "name": r.name,
                "enabled": r.enabled,
                "scope": r.scope.value,
                "zone": zones.get(r.zone_id) if r.zone_id is not None else None,
                "tag": r.tag,
                "check": _check_label(check) if check else None,
                "targets": target_names(r.target_ids),
            }
        )
    switched = []
    for c in sorted(checks.values(), key=lambda c: c.id):
        if c.alert_enabled:
            switched.append(
                {
                    "label": _check_label(c),
                    "threshold": c.alert_threshold,
                    "recovery": c.alert_recovery,
                    "cooldown_s": c.alert_cooldown_s,
                    "quiet_start": c.alert_quiet_start,
                    "quiet_end": c.alert_quiet_end,
                    "targets": target_names(c.alert_target_ids),
                }
            )
    doc = {
        "targets": [
            {"name": t.name, "kind": t.kind.value, "enabled": t.enabled, "config": t.config or {}}
            for t in targets
        ],
        "rules": rules,
        "checks": switched,
        "master_enabled": master_enabled(session, get_settings()),
    }
    text = yaml.safe_dump(doc, sort_keys=False, allow_unicode=True)
    return Response(content=text, media_type="text/yaml")
