import json
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from gridhaven import crypto
from gridhaven.alerts import senders
from gridhaven.alerts.dispatch import build_text, dispatch_due
from gridhaven.alerts.engine import aware, on_result
from gridhaven.config import Settings, get_settings
from gridhaven.db import SessionLocal
from gridhaven.models import (
    Alert,
    AlertKind,
    AlertMessage,
    AlertMessageKind,
    AlertMessageStatus,
    AlertRule,
    AlertRuleScope,
    AlertState,
    AlertTarget,
    Canvas,
    Check,
    CheckKind,
    CheckState,
    Node,
    NodeType,
    Setting,
    Zone,
)

T0 = datetime(2030, 1, 1, 12, 0, tzinfo=UTC)
DOWN, UP = CheckState.down, CheckState.up


def make_check(session: Session, label: str = "n", parent: Node | None = None, **kw) -> Check:
    canvas = session.scalars(select(Canvas)).first()
    if canvas is None:
        canvas = Canvas(name="c")
        session.add(canvas)
        session.flush()
    node = Node(
        canvas_id=canvas.id,
        type=NodeType.vm,
        label=label,
        parent_id=parent.id if parent else None,
    )
    session.add(node)
    session.flush()
    data = dict(node_id=node.id, kind=CheckKind.tcp, target=label, port=1) | kw
    check = Check(**data)
    session.add(check)
    session.commit()
    return check


def make_target(session: Session, name: str = "log", **kw) -> AlertTarget:
    target = AlertTarget(name=name, kind=kw.pop("kind", AlertKind.log), **kw)
    session.add(target)
    session.commit()
    return target


def feed(session: Session, check: Check, *states: CheckState, at: datetime = T0, step: int = 60):
    for i, state in enumerate(states):
        on_result(session, check, state, at + timedelta(seconds=step * i))


def messages(session: Session) -> list[AlertMessage]:
    return list(session.scalars(select(AlertMessage).order_by(AlertMessage.id)))


def test_switch_off_creates_nothing(session: Session) -> None:
    make_target(session)
    check = make_check(session)
    feed(session, check, *[DOWN] * 10)
    assert check.fail_count == 10
    assert session.scalars(select(Alert)).all() == []
    assert messages(session) == []


def test_threshold_opens_one_alert_with_message_per_target(session: Session) -> None:
    make_target(session, "a")
    make_target(session, "b")
    make_target(session, "off", enabled=False)
    check = make_check(session, alert_enabled=True, alert_threshold=3)
    feed(session, check, DOWN, DOWN)
    assert session.scalars(select(Alert)).all() == []
    on_result(session, check, DOWN, T0 + timedelta(minutes=2))
    alert = session.scalars(select(Alert)).one()
    assert alert.state == AlertState.open
    msgs = messages(session)
    assert len(msgs) == 2
    assert {m.kind for m in msgs} == {AlertMessageKind.down}
    assert all(m.status == AlertMessageStatus.pending for m in msgs)
    grace = get_settings().alert_fold_grace_s
    assert aware(msgs[0].next_attempt_at) == T0 + timedelta(minutes=2, seconds=grace)
    # more downs do not open a second alert
    feed(session, check, DOWN, DOWN, at=T0 + timedelta(minutes=3))
    assert len(session.scalars(select(Alert)).all()) == 1


def test_target_ids_restrict_recipients(session: Session) -> None:
    a = make_target(session, "a")
    make_target(session, "b")
    check = make_check(session, alert_enabled=True, alert_threshold=1, alert_target_ids=[a.id])
    feed(session, check, DOWN)
    assert [m.target_id for m in messages(session)] == [a.id]


def test_parent_and_child_fold_into_one_message(session: Session) -> None:
    make_target(session)
    gw = make_check(session, "gateway", alert_enabled=True, alert_threshold=1)
    child = make_check(session, "nas", parent=gw.node, alert_enabled=True, alert_threshold=1)
    feed(session, gw, DOWN)
    feed(session, child, DOWN)
    root, folded = session.scalars(select(Alert).order_by(Alert.id)).all()
    assert folded.root_alert_id == root.id and root.root_alert_id is None
    msgs = messages(session)
    assert len(msgs) == 1
    out = build_text(session, msgs[0], session.get(AlertTarget, msgs[0].target_id))
    assert out.text == "DOWN: gateway tcp gateway + 1 dependent service: nas"
    # the folded child resolves silently
    on_result(session, child, UP, T0 + timedelta(minutes=5))
    assert len(messages(session)) == 1


def test_child_first_then_parent_cancels_child_message(session: Session) -> None:
    make_target(session)
    gw = make_check(session, "gateway", alert_enabled=True, alert_threshold=1)
    child = make_check(session, "nas", parent=gw.node, alert_enabled=True, alert_threshold=1)
    feed(session, child, DOWN)
    assert messages(session)[0].status == AlertMessageStatus.pending
    feed(session, gw, DOWN, at=T0 + timedelta(minutes=1))
    child_msg, root_msg = messages(session)
    assert child_msg.status == AlertMessageStatus.cancelled
    assert root_msg.status == AlertMessageStatus.pending
    child_alert = session.scalars(select(Alert).where(Alert.check_id == child.id)).one()
    root_alert = session.scalars(select(Alert).where(Alert.check_id == gw.id)).one()
    assert child_alert.root_alert_id == root_alert.id
    # a cancelled down message means no recovery message for the child
    on_result(session, child, UP, T0 + timedelta(minutes=5))
    assert len(messages(session)) == 2


def test_unswitched_child_stays_silent(session: Session) -> None:
    make_target(session)
    gw = make_check(session, "gateway", alert_enabled=True, alert_threshold=1)
    child = make_check(session, "nas", parent=gw.node, alert_threshold=1)
    feed(session, gw, DOWN)
    feed(session, child, DOWN, DOWN)
    assert len(session.scalars(select(Alert)).all()) == 1


def test_recovery_and_reopen(session: Session) -> None:
    make_target(session)
    check = make_check(session, alert_enabled=True, alert_threshold=1, alert_cooldown_s=600)
    feed(session, check, DOWN)
    on_result(session, check, UP, T0 + timedelta(minutes=10))
    kinds = [m.kind for m in messages(session)]
    assert kinds == [AlertMessageKind.down, AlertMessageKind.recovery]
    assert aware(messages(session)[1].next_attempt_at) == T0 + timedelta(minutes=10)
    # down again within the cooldown reopens: no new down message
    on_result(session, check, DOWN, T0 + timedelta(minutes=12))
    alert = session.scalars(select(Alert)).one()
    assert alert.state == AlertState.open and alert.alert_count == 2
    assert len(messages(session)) == 2
    # after the cooldown a new alert is opened
    on_result(session, check, UP, T0 + timedelta(minutes=13))
    on_result(session, check, DOWN, T0 + timedelta(minutes=30))
    assert len(session.scalars(select(Alert)).all()) == 2


def test_recovery_disabled(session: Session) -> None:
    make_target(session)
    check = make_check(session, alert_enabled=True, alert_threshold=1, alert_recovery=False)
    feed(session, check, DOWN, UP)
    assert [m.kind for m in messages(session)] == [AlertMessageKind.down]


def test_quiet_hours_hold_message_until_window_end(session: Session) -> None:
    make_target(session)
    check = make_check(
        session,
        alert_enabled=True,
        alert_threshold=1,
        alert_quiet_start="22:00",
        alert_quiet_end="07:00",
    )
    on_result(session, check, DOWN, datetime(2030, 1, 1, 23, 0, tzinfo=UTC))
    assert aware(messages(session)[0].next_attempt_at) == datetime(2030, 1, 2, 7, 0, tzinfo=UTC)
    # after midnight inside the window: same-day end
    other = make_check(
        session,
        "b",
        alert_enabled=True,
        alert_threshold=1,
        alert_quiet_start="22:00",
        alert_quiet_end="07:00",
    )
    on_result(session, other, DOWN, datetime(2030, 1, 2, 3, 0, tzinfo=UTC))
    assert aware(messages(session)[1].next_attempt_at) == datetime(2030, 1, 2, 7, 0, tzinfo=UTC)
    # outside the window: grace only
    third = make_check(
        session,
        "c",
        alert_enabled=True,
        alert_threshold=1,
        alert_quiet_start="22:00",
        alert_quiet_end="07:00",
    )
    at = datetime(2030, 1, 2, 12, 0, tzinfo=UTC)
    on_result(session, third, DOWN, at)
    assert aware(messages(session)[2].next_attempt_at) == at + timedelta(seconds=30)


def test_quiet_hours_use_configured_timezone(session: Session) -> None:
    make_target(session)
    check = make_check(
        session,
        alert_enabled=True,
        alert_threshold=1,
        alert_quiet_start="22:00",
        alert_quiet_end="07:00",
    )
    settings = Settings(secret_key="x", timezone="Europe/Berlin")  # type: ignore[call-arg]
    # 21:30 UTC is 22:30 in Berlin (winter): inside the window, ends 07:00 local = 06:00 UTC
    on_result(session, check, DOWN, datetime(2030, 1, 1, 21, 30, tzinfo=UTC), settings)
    assert aware(messages(session)[0].next_attempt_at) == datetime(2030, 1, 2, 6, 0, tzinfo=UTC)


def webhook(session: Session, url: str = "https://hooks.example/secret-path") -> AlertTarget:
    return make_target(
        session, "hook", kind=AlertKind.webhook, secret=crypto.encrypt(json.dumps({"url": url}))
    )


def factory_for(session: Session):
    return lambda: SessionLocal(bind=session.get_bind())


def settings(**kw) -> Settings:
    return Settings(secret_key="x", **kw)  # type: ignore[call-arg]


async def test_webhook_failure_retries_then_fails(
    session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        return httpx.Response(500)

    monkeypatch.setattr(senders, "HTTP_TRANSPORT", httpx.MockTransport(handler))
    webhook(session)
    check = make_check(session, alert_enabled=True, alert_threshold=1)
    feed(session, check, DOWN)
    conf = settings(alert_max_attempts=3)
    now = T0 + timedelta(minutes=1)
    assert await dispatch_due(factory_for(session), now, conf) == 1
    session.expire_all()
    msg = messages(session)[0]
    assert (msg.attempts, msg.status) == (1, AlertMessageStatus.pending)
    assert "500" in msg.last_error and "secret-path" not in msg.last_error
    assert aware(msg.next_attempt_at) == now + timedelta(seconds=30)
    assert await dispatch_due(factory_for(session), now + timedelta(seconds=10), conf) == 0
    assert await dispatch_due(factory_for(session), now + timedelta(seconds=30), conf) == 1
    session.expire_all()
    assert aware(messages(session)[0].next_attempt_at) == now + timedelta(seconds=30 + 60)
    assert await dispatch_due(factory_for(session), now + timedelta(minutes=5), conf) == 1
    session.expire_all()
    assert messages(session)[0].status == AlertMessageStatus.failed
    assert await dispatch_due(factory_for(session), now + timedelta(hours=1), conf) == 0
    assert len(calls) == 3


async def test_webhook_success_posts_payload(
    session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(204)

    monkeypatch.setattr(senders, "HTTP_TRANSPORT", httpx.MockTransport(handler))
    webhook(session)
    check = make_check(session, "gw", alert_enabled=True, alert_threshold=1)
    feed(session, check, DOWN)
    assert await dispatch_due(factory_for(session), T0 + timedelta(minutes=1), settings()) == 1
    body = json.loads(seen[0].content)
    assert body["event"] == "down" and body["text"] == "DOWN: gw tcp gw"
    assert body["node"] == "gw" and body["state"] == "down" and body["check_id"] == check.id
    session.expire_all()
    msg = messages(session)[0]
    assert msg.status == AlertMessageStatus.sent and msg.sent_at is not None


async def test_master_switch_off_sends_nothing(
    session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise AssertionError("must not send")

    monkeypatch.setattr(senders, "HTTP_TRANSPORT", httpx.MockTransport(handler))
    webhook(session)
    check = make_check(session, alert_enabled=True, alert_threshold=1)
    feed(session, check, DOWN)
    conf = settings(alerts_enabled=False)
    assert await dispatch_due(factory_for(session), T0 + timedelta(hours=1), conf) == 0
    session.expire_all()
    assert messages(session)[0].status == AlertMessageStatus.pending


async def test_log_target_writes_to_alert_logger(
    session: Session, caplog: pytest.LogCaptureFixture
) -> None:
    make_target(session)
    check = make_check(session, "gw", alert_enabled=True, alert_threshold=1)
    feed(session, check, DOWN, UP)
    with caplog.at_level("WARNING", logger="gridhaven.alerts"):
        assert await dispatch_due(factory_for(session), T0 + timedelta(hours=1), settings()) == 2
    texts = [r.getMessage() for r in caplog.records if r.name == "gridhaven.alerts"]
    assert texts[0] == "DOWN: gw tcp gw"
    assert texts[1].startswith("RECOVERED: gw tcp gw after ")


def add_rule(session: Session, scope: AlertRuleScope, **kw) -> AlertRule:
    rule = AlertRule(name=kw.pop("name", f"r{scope.value}"), scope=scope, **kw)
    session.add(rule)
    session.commit()
    return rule


def test_everything_rule_alerts_a_check_with_its_switch_off(session: Session) -> None:
    make_target(session)
    check = make_check(session, alert_threshold=2)
    add_rule(session, AlertRuleScope.everything)
    feed(session, check, DOWN)
    assert session.scalars(select(Alert)).all() == []
    feed(session, check, DOWN, at=T0 + timedelta(minutes=1))
    assert len(session.scalars(select(Alert)).all()) == 1
    assert len(messages(session)) == 1


def test_disabled_rule_does_not_alert(session: Session) -> None:
    make_target(session)
    check = make_check(session, alert_threshold=1)
    add_rule(session, AlertRuleScope.everything, enabled=False)
    feed(session, check, DOWN)
    assert session.scalars(select(Alert)).all() == []


def test_zone_tag_and_service_rules_match_only_their_checks(session: Session) -> None:
    make_target(session)
    canvas = Canvas(name="z")
    session.add(canvas)
    session.flush()
    zone = Zone(canvas_id=canvas.id, name="dmz")
    session.add(zone)
    session.flush()
    in_zone = make_check(session, "a", alert_threshold=1)
    in_zone.node.zone_id = zone.id
    tagged = make_check(session, "b", alert_threshold=1)
    tagged.node.meta_json = {"tags": ["Prod", 7]}
    single = make_check(session, "c", alert_threshold=1)
    other = make_check(session, "d", alert_threshold=1)
    session.commit()
    add_rule(session, AlertRuleScope.zone, name="z", zone_id=zone.id)
    add_rule(session, AlertRuleScope.tag, name="t", tag="prod")
    add_rule(session, AlertRuleScope.service, name="s", check_id=single.id)
    for check in (in_zone, tagged, single, other):
        feed(session, check, DOWN)
    opened = {a.check_id for a in session.scalars(select(Alert))}
    assert opened == {in_zone.id, tagged.id, single.id}


def test_targets_follow_check_then_rules_then_all(session: Session) -> None:
    a = make_target(session, "a")
    b = make_target(session, "b")
    c = make_target(session, "c")
    # rules with explicit targets: union
    one = make_check(session, "one", alert_threshold=1)
    add_rule(session, AlertRuleScope.service, name="r1", check_id=one.id, target_ids=[a.id])
    add_rule(session, AlertRuleScope.everything, name="r2", target_ids=[b.id])
    feed(session, one, DOWN)
    assert sorted(m.target_id for m in messages(session)) == [a.id, b.id]
    # the check's own list wins over rules
    two = make_check(session, "two", alert_threshold=1, alert_target_ids=[c.id])
    before = len(messages(session))
    feed(session, two, DOWN)
    assert [m.target_id for m in messages(session)[before:]] == [c.id]
    # a rule with null targets means every enabled target
    add_rule(session, AlertRuleScope.everything, name="r3")
    three = make_check(session, "three", alert_threshold=1)
    before = len(messages(session))
    feed(session, three, DOWN)
    assert sorted(m.target_id for m in messages(session)[before:]) == [a.id, b.id, c.id]


async def test_master_setting_overrides_env_default(
    session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise AssertionError("must not send")

    monkeypatch.setattr(senders, "HTTP_TRANSPORT", httpx.MockTransport(handler))
    webhook(session)
    check = make_check(session, alert_enabled=True, alert_threshold=1)
    feed(session, check, DOWN)
    session.add(Setting(key="alerts.master_enabled", value_json=False))
    session.commit()
    conf = settings(alerts_enabled=True)
    assert await dispatch_due(factory_for(session), T0 + timedelta(hours=1), conf) == 0
    session.expire_all()
    assert messages(session)[0].status == AlertMessageStatus.pending
