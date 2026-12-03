from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import select

from gridhaven.agent_release import (
    ROLLOUT_KEY,
    is_outdated,
    latest_release,
    rollout_bucket,
    rollout_pct,
)
from gridhaven.api.deps import SessionDep
from gridhaven.models import Agent, Setting

router = APIRouter(prefix="/agent-release", tags=["agents"])


class AgentReleaseOut(BaseModel):
    latest_version: str | None
    sha256: str | None
    outdated: int
    total: int
    rollout_pct: int
    rollout_source: Literal["setting", "env"]
    eligible: int


class RolloutIn(BaseModel):
    rollout_pct: int = Field(ge=0, le=100)


def _out(session: SessionDep) -> AgentReleaseOut:
    release = latest_release()
    latest = release.version if release else None
    rows = list(session.execute(select(Agent.version, Agent.agent_uid)))
    pct, source = rollout_pct(session)
    stale = [uid for v, uid in rows if is_outdated(v, latest)]
    return AgentReleaseOut(
        latest_version=latest,
        sha256=release.sha256 if release else None,
        outdated=len(stale),
        total=len(rows),
        rollout_pct=pct,
        rollout_source=source,
        eligible=sum(1 for uid in stale if rollout_bucket(uid) < pct),
    )


@router.get("", response_model=AgentReleaseOut)
def agent_release(session: SessionDep) -> AgentReleaseOut:
    return _out(session)


@router.put("/rollout", response_model=AgentReleaseOut)
def set_rollout(body: RolloutIn, session: SessionDep) -> AgentReleaseOut:
    row = session.get(Setting, ROLLOUT_KEY)
    if row is None:
        session.add(Setting(key=ROLLOUT_KEY, value_json=body.rollout_pct))
    else:
        row.value_json = body.rollout_pct
    session.commit()
    return _out(session)
