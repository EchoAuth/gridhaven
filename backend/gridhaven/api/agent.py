"""Endpoints the remote node agent calls, authenticated by its own `gha_` bearer token."""

import threading
import time
from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import select

from gridhaven import agents
from gridhaven.api.deps import SessionDep
from gridhaven.auth import hash_secret
from gridhaven.config import get_settings
from gridhaven.models import Agent, AgentToken

router = APIRouter(prefix="/agent", tags=["agents"])

TOKEN_PREFIX = "gha_"
MAX_BODY = 64 * 1024
TOUCH_S = 60

_UID = r"^[A-Za-z0-9-]{8,64}$"
_windows: dict[int, list[float]] = {}
_lock = threading.Lock()


def reset_rate_limits() -> None:
    """Forget every rate-limit window (tests)."""
    with _lock:
        _windows.clear()


def _take_slot(token_id: int, limit: int, now: float) -> int | None:
    """Count this request; return seconds to wait when the minute window is full."""
    with _lock:
        hits = [t for t in _windows.get(token_id, []) if now - t < 60]
        if len(hits) >= limit:
            _windows[token_id] = hits
            return max(1, int(60 - (now - hits[0]) + 0.999))
        hits.append(now)
        _windows[token_id] = hits
    return None


def agent_token(request: Request, session: SessionDep) -> AgentToken:
    scheme, _, value = request.headers.get("Authorization", "").partition(" ")
    value = value.strip()
    if scheme.lower() != "bearer" or not value.startswith(TOKEN_PREFIX):
        raise HTTPException(status_code=401, detail="Not authenticated")
    token = session.scalar(
        select(AgentToken).where(
            AgentToken.token_hash == hash_secret(value), AgentToken.revoked.is_(False)
        )
    )
    if token is None:
        raise HTTPException(status_code=401, detail="Not authenticated")
    return token


AgentTokenDep = Annotated[AgentToken, Depends(agent_token)]


class EnrollIn(BaseModel):
    agent_uid: str = Field(pattern=_UID)
    name: str | None = Field(default=None, min_length=1, max_length=120)
    hostname: str = Field(max_length=255)
    os: str = Field(max_length=120)
    kernel: str = Field(max_length=120)
    version: str = Field(max_length=32)
    interval_s: int = Field(ge=10, le=3600)


class EnrollOut(BaseModel):
    agent_id: int
    node_id: int
    interval_s: int
    server_time: datetime


class DiskIn(BaseModel):
    mount: str = Field(max_length=255)
    used_bytes: int = Field(ge=0)
    total_bytes: int = Field(ge=0)


class ReportIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    agent_uid: str = Field(pattern=_UID)
    sent_at: datetime
    version: str = Field(max_length=32)
    uptime_s: int = Field(ge=0)
    cpu_pct: float = Field(ge=0)
    load1: float = Field(ge=0)
    mem_pct: float = Field(ge=0)
    swap_pct: float = Field(ge=0)
    disks: list[DiskIn] = Field(max_length=64)
    net_rx_bps: float = Field(ge=0)
    net_tx_bps: float = Field(ge=0)
    public_ip: str | None = Field(default=None, max_length=64)


class ReportOut(BaseModel):
    next_in_s: int


def _touch(token: AgentToken, now: datetime) -> None:
    last = token.last_used_at
    if last is not None and last.tzinfo is None:
        last = last.replace(tzinfo=UTC)
    if last is None or (now - last).total_seconds() >= TOUCH_S:
        token.last_used_at = now


@router.post("/enroll", response_model=EnrollOut)
def enroll(body: EnrollIn, token: AgentTokenDep, session: SessionDep) -> EnrollOut:
    now = datetime.now(UTC)
    agent = session.scalar(select(Agent).where(Agent.token_id == token.id))
    if agent is not None and agent.agent_uid != body.agent_uid:
        raise HTTPException(status_code=409, detail="Token is already enrolled by another agent")
    if agent is None:
        agent = Agent(token_id=token.id, agent_uid=body.agent_uid, name=body.name or body.hostname)
        session.add(agent)
    if body.name:
        agent.name = body.name
    agent.hostname = body.hostname
    agent.os = body.os
    agent.kernel = body.kernel
    agent.version = body.version
    agent.interval_s = body.interval_s
    _touch(token, now)
    session.flush()
    try:
        node = agents.ensure_node(session, agent)
    except ValueError as exc:
        session.rollback()
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return EnrollOut(
        agent_id=agent.id, node_id=node.id, interval_s=agent.interval_s, server_time=now
    )


@router.post("/report", status_code=202, response_model=ReportOut)
async def report(request: Request, token: AgentTokenDep, session: SessionDep) -> ReportOut:
    settings = get_settings()
    wait = _take_slot(token.id, settings.agent_rate_per_min, time.monotonic())
    if wait is not None:
        raise HTTPException(
            status_code=429, detail="Too many reports", headers={"Retry-After": str(wait)}
        )
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > MAX_BODY:
        raise HTTPException(status_code=413, detail="Report too large")
    raw = await request.body()
    if len(raw) > MAX_BODY:
        raise HTTPException(status_code=413, detail="Report too large")
    try:
        body = ReportIn.model_validate_json(raw)
    except ValidationError as exc:
        raise RequestValidationError(
            exc.errors(include_url=False, include_context=False, include_input=False)
        ) from exc
    agent = session.scalar(select(Agent).where(Agent.token_id == token.id))
    if agent is None or agent.agent_uid != body.agent_uid:
        raise HTTPException(status_code=409, detail="Agent is not enrolled")
    now = datetime.now(UTC)
    _touch(token, now)
    data: dict[str, Any] = body.model_dump(mode="json")
    agents.record_report(session, agent, data, now)
    return ReportOut(next_in_s=agent.interval_s)
