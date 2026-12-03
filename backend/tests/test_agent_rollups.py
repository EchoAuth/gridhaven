from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from alembic import command
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, func, inspect, select
from sqlalchemy.orm import Session
from test_agents import enrolled

from gridhaven import agent_rollups
from gridhaven.db import SessionLocal, get_engine
from gridhaven.migrate import alembic_config
from gridhaven.models import Agent, AgentMetric, AgentMetricRollup

BASE = datetime(2030, 1, 10, 12, 0, tzinfo=UTC)  # on an hour boundary


def app_session() -> Session:
    return SessionLocal(bind=get_engine())


def agent_id(client: TestClient) -> int:
    enrolled(client)
    with app_session() as s:
        return s.scalars(select(Agent)).one().id


def add_raw(s: Session, aid: int, at: datetime, cpu: float, mem: float = 50.0) -> None:
    s.add(AgentMetric(agent_id=aid, at=at, cpu_pct=cpu, mem_pct=mem, load1=1.0))


def rollups(s: Session, size: int) -> list[AgentMetricRollup]:
    return list(
        s.scalars(
            select(AgentMetricRollup)
            .where(AgentMetricRollup.bucket_s == size)
            .order_by(AgentMetricRollup.at)
        )
    )


def test_migration_round_trip(tmp_path: Path) -> None:
    url = f"sqlite:///{tmp_path / 'm.db'}"
    cfg = alembic_config(url)
    command.upgrade(cfg, "0026")
    engine = create_engine(url)
    assert "agent_metric_rollups" in inspect(engine).get_table_names()
    command.downgrade(cfg, "0025")
    assert "agent_metric_rollups" not in inspect(engine).get_table_names()
    engine.dispose()


def test_floor_bucket() -> None:
    at = datetime(2030, 1, 1, 10, 7, 31, tzinfo=UTC)
    assert agent_rollups.floor_bucket(at, 300) == datetime(2030, 1, 1, 10, 5, tzinfo=UTC)
    assert agent_rollups.floor_bucket(at.replace(tzinfo=None), 3600) == datetime(
        2030, 1, 1, 10, 0, tzinfo=UTC
    )


def test_five_minute_rollup_and_incomplete_bucket(client: TestClient) -> None:
    aid = agent_id(client)
    with app_session() as s:
        for i in range(12):
            add_raw(s, aid, BASE + timedelta(seconds=i * 25), 10 + i * 5)
        add_raw(s, aid, BASE + timedelta(minutes=5, seconds=10), 99)  # current bucket
        s.commit()
        out = agent_rollups.rollup(s, BASE + timedelta(minutes=5, seconds=40), 48)
        assert out[300] == 1
        (row,) = rollups(s, 300)
        assert row.samples == 12
        assert row.cpu_avg == pytest.approx(37.5) and row.cpu_max == 65
        assert row.mem_avg == 50 and row.load1_max == 1.0
        assert row.at.replace(tzinfo=UTC) == BASE
        assert rollups(s, 3600) == []  # the hour is not complete


def test_rollup_is_idempotent(client: TestClient) -> None:
    aid = agent_id(client)
    now = BASE + timedelta(hours=2, minutes=1)
    with app_session() as s:
        for i in range(30):
            add_raw(s, aid, BASE + timedelta(minutes=i * 4), i)
        s.commit()
        agent_rollups.rollup(s, now, 48)
        before = [(r.at, r.samples, r.cpu_avg) for r in rollups(s, 300) + rollups(s, 3600)]
        again = agent_rollups.rollup(s, now, 48)
        after = [(r.at, r.samples, r.cpu_avg) for r in rollups(s, 300) + rollups(s, 3600)]
        assert before == after and len(before) > 0
        assert again == {300: 0, 3600: 0}
        assert s.scalar(select(func.count()).select_from(AgentMetricRollup)) == len(before)


def test_hourly_uses_raw_samples_not_average_of_averages(client: TestClient) -> None:
    aid = agent_id(client)
    with app_session() as s:
        # first 5 min bucket: 1 sample at 0, second: 3 samples at 100
        add_raw(s, aid, BASE, 0)
        for i in range(3):
            add_raw(s, aid, BASE + timedelta(minutes=5, seconds=i), 100)
        s.commit()
        agent_rollups.rollup(s, BASE + timedelta(hours=1, minutes=1), 48)
        (hour,) = rollups(s, 3600)
        assert hour.samples == 4
        assert hour.cpu_avg == 75 and hour.cpu_max == 100  # not (0 + 100) / 2


def test_purge_tiers(client: TestClient) -> None:
    aid = agent_id(client)
    now = BASE + timedelta(days=40)
    with app_session() as s:
        s.query(AgentMetric).delete()
        old = now - timedelta(hours=60)
        add_raw(s, aid, old, 10)  # old and rolled up: dropped
        add_raw(s, aid, now - timedelta(hours=59), 20)  # old, not rolled up: kept
        add_raw(s, aid, now - timedelta(hours=1), 30)  # recent: kept
        s.commit()
        agent_rollups.rollup(s, now - timedelta(hours=59, minutes=30), 48 * 100)
        s.add(AgentMetricRollup(agent_id=aid, bucket_s=300, at=now - timedelta(days=8), samples=1))
        s.add(AgentMetricRollup(agent_id=aid, bucket_s=300, at=now - timedelta(days=6), samples=1))
        s.add(
            AgentMetricRollup(agent_id=aid, bucket_s=3600, at=now - timedelta(days=31), samples=1)
        )
        s.add(
            AgentMetricRollup(agent_id=aid, bucket_s=3600, at=now - timedelta(days=29), samples=1)
        )
        s.commit()
        # the hour-59 sample is in a bucket nobody rolled up
        for r in list(rollups(s, 300)):
            if r.at.replace(tzinfo=UTC) == agent_rollups.floor_bucket(
                now - timedelta(hours=59), 300
            ):
                s.delete(r)
        s.commit()
        agent_rollups.purge(s, now, 48, 7, 30)
        assert sorted(m.cpu_pct for m in s.scalars(select(AgentMetric))) == [20, 30]
        assert {r.at.replace(tzinfo=UTC) for r in rollups(s, 300)} >= {now - timedelta(days=6)}
        assert all(r.at.replace(tzinfo=UTC) > now - timedelta(days=7) for r in rollups(s, 300))
        assert [r.at.replace(tzinfo=UTC) for r in rollups(s, 3600)] == [now - timedelta(days=29)]


def test_purge_keeps_newest_raw_row(client: TestClient) -> None:
    aid = agent_id(client)
    now = BASE + timedelta(days=20)
    with app_session() as s:
        s.query(AgentMetric).delete()
        add_raw(s, aid, now - timedelta(days=10), 5)
        add_raw(s, aid, now - timedelta(days=11), 6)
        s.commit()
        agent_rollups.rollup(s, now, 48 * 100)
        agent_rollups.purge(s, now, 48, 7, 30)
        assert [m.cpu_pct for m in s.scalars(select(AgentMetric))] == [5]


def seed_rollups(aid: int, now: datetime) -> None:
    with app_session() as s:
        s.query(AgentMetric).delete()
        for i in range(10 * 24 * 12):
            at = agent_rollups.floor_bucket(now - timedelta(minutes=5 * i), 300)
            s.add(
                AgentMetricRollup(
                    agent_id=aid,
                    bucket_s=300,
                    at=at,
                    samples=10,
                    cpu_avg=20,
                    cpu_max=40,
                    mem_avg=30,
                    mem_max=35,
                )
            )
        for i in range(10 * 24):
            at = agent_rollups.floor_bucket(now - timedelta(hours=i), 3600)
            s.add(
                AgentMetricRollup(
                    agent_id=aid,
                    bucket_s=3600,
                    at=at,
                    samples=120,
                    cpu_avg=25,
                    cpu_max=90,
                    mem_avg=31,
                    mem_max=36,
                )
            )
        s.commit()


def test_node_agent_ranges(client: TestClient) -> None:
    _, out = enrolled(client)
    node_id = out["node_id"]
    with app_session() as s:
        aid = s.scalars(select(Agent)).one().id
    seed_rollups(aid, datetime.now(UTC))
    url = f"/api/nodes/{node_id}/agent"

    week = client.get(url, params={"range": "7d"}).json()["history"]
    assert 0 < len(week) <= 336
    ats = [p["at"] for p in week]
    assert ats == sorted(ats) and len(set(ats)) == len(ats)
    assert all(p["cpu_max"] == 40 for p in week)

    month = client.get(url, params={"range": "30d"}).json()["history"]
    assert 0 < len(month) <= 720
    assert all(p["cpu_max"] == 90 for p in month)  # hourly rollups only

    day = client.get(url, params={"range": "24h"}).json()["history"]
    assert 0 < len(day) <= 288 and day[0]["cpu_max"] == 40  # gap filled from rollups
    assert client.get(url).json()["history"] == day
    hour = client.get(url, params={"range": "1h"}).json()["history"]
    assert 0 < len(hour) <= 288
    assert client.get(url, params={"range": "bogus"}).status_code == 422


def test_deleting_agent_cascades_rollups(client: TestClient) -> None:
    aid = agent_id(client)
    with app_session() as s:
        s.add(AgentMetricRollup(agent_id=aid, bucket_s=300, at=BASE, samples=1))
        s.commit()
        s.connection().exec_driver_sql("PRAGMA foreign_keys=ON")
        s.delete(s.get(Agent, aid))
        s.commit()
        assert s.scalar(select(func.count()).select_from(AgentMetricRollup)) == 0
