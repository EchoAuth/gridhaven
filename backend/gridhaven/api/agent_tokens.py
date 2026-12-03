from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import select

from gridhaven.agent_release import is_outdated, latest_version
from gridhaven.agents import is_online
from gridhaven.api.deps import SessionDep, UserDep, get_or_404
from gridhaven.auth import hash_secret, new_secret
from gridhaven.models import Agent, AgentToken, Canvas

router = APIRouter(prefix="/agent-tokens", tags=["agents"])

TOKEN_PREFIX = "gha_"


class AgentTokenCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    canvas_id: int | None = None
    tags: list[str] = Field(default_factory=list, max_length=20)


class AgentSummary(BaseModel):
    id: int
    name: str
    hostname: str
    version: str
    last_seen_at: datetime | None
    node_id: int | None
    online: bool
    machine_id: str = ""
    outdated: bool = False


class AgentTokenOut(BaseModel):
    id: int
    name: str
    prefix: str
    tags: list[str]
    canvas_id: int | None
    enrolment_key_id: int | None = None
    created_at: datetime
    last_used_at: datetime | None = None
    agent: AgentSummary | None = None


class AgentTokenCreated(AgentTokenOut):
    token: str


def _utc(value: datetime | None) -> datetime | None:
    return value.replace(tzinfo=UTC) if value is not None and value.tzinfo is None else value


def summary_of(agent: Agent, now: datetime) -> AgentSummary:
    return AgentSummary(
        id=agent.id,
        name=agent.name,
        hostname=agent.hostname,
        version=agent.version,
        last_seen_at=_utc(agent.last_seen_at),
        node_id=agent.node_id,
        online=is_online(agent, now),
        machine_id=(agent.machine_id or "")[:12],
        outdated=is_outdated(agent.version, latest_version()),
    )


def _out(row: AgentToken, agent: Agent | None, now: datetime) -> AgentTokenOut:
    summary = summary_of(agent, now) if agent is not None else None
    return AgentTokenOut(
        id=row.id,
        name=row.name,
        prefix=row.prefix,
        tags=list(row.tags or []),
        canvas_id=row.canvas_id,
        enrolment_key_id=row.enrolment_key_id,
        created_at=_utc(row.created_at),  # type: ignore[arg-type]
        last_used_at=_utc(row.last_used_at),
        agent=summary,
    )


@router.get("", response_model=list[AgentTokenOut])
def list_agent_tokens(_user: UserDep, session: SessionDep) -> list[AgentTokenOut]:
    rows = session.scalars(
        select(AgentToken)
        .where(AgentToken.revoked.is_(False))
        .order_by(AgentToken.created_at.desc(), AgentToken.id.desc())
    ).all()
    agents = {a.token_id: a for a in session.scalars(select(Agent))}
    now = datetime.now(UTC)
    return [_out(r, agents.get(r.id), now) for r in rows]


@router.post("", status_code=201, response_model=AgentTokenCreated)
def create_agent_token(
    body: AgentTokenCreate, _user: UserDep, session: SessionDep
) -> AgentTokenCreated:
    if body.canvas_id is not None and session.get(Canvas, body.canvas_id) is None:
        raise HTTPException(status_code=422, detail=f"Canvas {body.canvas_id} not found")
    secret = new_secret(TOKEN_PREFIX)
    row = AgentToken(
        name=body.name,
        token_hash=hash_secret(secret),
        prefix=secret[len(TOKEN_PREFIX) :][:8],
        canvas_id=body.canvas_id,
        tags=[t.strip() for t in body.tags if t.strip()],
    )
    session.add(row)
    session.commit()
    out = _out(row, None, datetime.now(UTC))
    return AgentTokenCreated(**out.model_dump(), token=secret)


@router.delete("/{token_id}", status_code=204)
def revoke_agent_token(token_id: int, _user: UserDep, session: SessionDep) -> Response:
    row = get_or_404(session, AgentToken, token_id)
    if row.revoked:
        raise HTTPException(status_code=404, detail=f"AgentToken {token_id} not found")
    row.revoked = True
    session.commit()
    return Response(status_code=204)


@router.post("/{token_id}/rotate", response_model=AgentTokenCreated)
def rotate_agent_token(token_id: int, _user: UserDep, session: SessionDep) -> AgentTokenCreated:
    old = get_or_404(session, AgentToken, token_id)
    if old.revoked:
        raise HTTPException(status_code=404, detail=f"AgentToken {token_id} not found")
    secret = new_secret(TOKEN_PREFIX)
    row = AgentToken(
        name=old.name,
        token_hash=hash_secret(secret),
        prefix=secret[len(TOKEN_PREFIX) :][:8],
        canvas_id=old.canvas_id,
        enrolment_key_id=old.enrolment_key_id,
        tags=list(old.tags or []),
    )
    session.add(row)
    session.flush()
    agent = session.scalar(select(Agent).where(Agent.token_id == old.id))
    if agent is not None:
        agent.token_id = row.id
    old.revoked = True
    session.commit()
    out = _out(row, agent, datetime.now(UTC))
    return AgentTokenCreated(**out.model_dump(), token=secret)
