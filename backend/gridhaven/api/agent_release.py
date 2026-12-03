from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import select

from gridhaven.agent_release import is_outdated, latest_release
from gridhaven.api.deps import SessionDep
from gridhaven.models import Agent

router = APIRouter(prefix="/agent-release", tags=["agents"])


class AgentReleaseOut(BaseModel):
    latest_version: str | None
    sha256: str | None
    outdated: int
    total: int


@router.get("", response_model=AgentReleaseOut)
def agent_release(session: SessionDep) -> AgentReleaseOut:
    release = latest_release()
    latest = release.version if release else None
    versions = list(session.scalars(select(Agent.version)))
    return AgentReleaseOut(
        latest_version=latest,
        sha256=release.sha256 if release else None,
        outdated=sum(1 for v in versions if is_outdated(v, latest)),
        total=len(versions),
    )
