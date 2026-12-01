"""Alert rules: who alerts beyond the per-check switch, and the master switch."""

from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from gridhaven.config import Settings
from gridhaven.models import AlertRule, AlertRuleScope, Check, Node, Setting

MASTER_KEY = "alerts.master_enabled"


def node_tags(node: Node) -> set[str]:
    raw: Any = (node.meta_json or {}).get("tags")
    if not isinstance(raw, list):
        return set()
    return {t.strip().lower() for t in raw if isinstance(t, str) and t.strip()}


def matching_rules(session: Session, check: Check) -> list[AlertRule]:
    node = check.node
    tags = node_tags(node)
    out = []
    for rule in session.scalars(
        select(AlertRule).where(AlertRule.enabled.is_(True)).order_by(AlertRule.id)
    ):
        if (
            rule.scope == AlertRuleScope.everything
            or (rule.scope == AlertRuleScope.zone and node.zone_id == rule.zone_id)
            or (rule.scope == AlertRuleScope.tag and (rule.tag or "").lower() in tags)
            or (rule.scope == AlertRuleScope.service and rule.check_id == check.id)
        ):
            out.append(rule)
    return out


def master_row(session: Session) -> bool | None:
    row = session.get(Setting, MASTER_KEY)
    if row is not None and isinstance(row.value_json, bool):
        return row.value_json
    return None


def master_enabled(session: Session, settings: Settings) -> bool:
    value = master_row(session)
    return settings.alerts_enabled if value is None else value
