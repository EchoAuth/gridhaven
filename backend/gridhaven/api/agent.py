"""Endpoints the remote node agent calls, authenticated by its own `gha_` bearer token."""

import math
import random
import secrets
import threading
import time
from datetime import UTC, datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import select

from gridhaven import agents
from gridhaven.agent_ingest import get_limiter, jittered_interval, reset_limiter
from gridhaven.agent_release import latest_version, rollout_pct, update_offer
from gridhaven.api.deps import SessionDep
from gridhaven.auth import hash_secret, new_secret
from gridhaven.config import get_settings
from gridhaven.models import Agent, AgentToken, EnrolmentKey
from gridhaven.schemas.specs import NicIn, StorageIn

router = APIRouter(prefix="/agent", tags=["agents"])

TOKEN_PREFIX = "gha_"
KEY_PREFIX = "ghk_"
MAX_BODY = 256 * 1024
TOUCH_S = 60

_UID = r"^[A-Za-z0-9-]{8,64}$"
_MACHINE = r"^[a-f0-9]{64}$"
_windows: dict[tuple[str, int], list[float]] = {}
_lock = threading.Lock()


def reset_rate_limits() -> None:
    """Forget every rate-limit window (tests)."""
    with _lock:
        _windows.clear()
    reset_limiter()


def _take_slot(slot: tuple[str, int], limit: int, now: float) -> int | None:
    """Count this request; return seconds to wait when the minute window is full."""
    with _lock:
        hits = [t for t in _windows.get(slot, []) if now - t < 60]
        if len(hits) >= limit:
            _windows[slot] = hits
            return max(1, int(60 - (now - hits[0]) + 0.999))
        hits.append(now)
        _windows[slot] = hits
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


def enrolment_key(request: Request, session: SessionDep) -> EnrolmentKey:
    scheme, _, value = request.headers.get("Authorization", "").partition(" ")
    value = value.strip()
    if scheme.lower() != "bearer" or not value.startswith(KEY_PREFIX):
        raise HTTPException(status_code=401, detail="Not authenticated")
    key = session.scalar(
        select(EnrolmentKey).where(
            EnrolmentKey.key_hash == hash_secret(value), EnrolmentKey.revoked.is_(False)
        )
    )
    if key is None:
        raise HTTPException(status_code=401, detail="Not authenticated")
    return key


EnrolmentKeyDep = Annotated[EnrolmentKey, Depends(enrolment_key)]


class EnrollIn(BaseModel):
    agent_uid: str = Field(pattern=_UID)
    name: str | None = Field(default=None, min_length=1, max_length=120)
    hostname: str = Field(max_length=255)
    os: str = Field(max_length=120)
    kernel: str = Field(max_length=120)
    version: str = Field(max_length=32)
    interval_s: int = Field(ge=10, le=3600)
    machine_id: str | None = Field(default=None, pattern=_MACHINE)
    tags: list[str] = Field(default_factory=list, max_length=20)


class EnrollKeyIn(EnrollIn):
    machine_id: str = Field(pattern=_MACHINE)  # type: ignore[assignment]


class EnrollKeyOut(BaseModel):
    agent_id: int
    node_id: int
    agent_uid: str
    token: str
    interval_s: int
    server_time: datetime
    cloned: bool
    latest_version: str | None = None


class EnrollOut(BaseModel):
    agent_id: int
    node_id: int
    interval_s: int
    server_time: datetime
    latest_version: str | None = None


class DiskIn(BaseModel):
    mount: str = Field(max_length=255)
    used_bytes: int = Field(ge=0)
    total_bytes: int = Field(ge=0)


class BacklogIn(BaseModel):
    """A sample the agent buffered while offline; `sent_at` is when it was taken."""

    model_config = ConfigDict(extra="ignore")

    sent_at: datetime
    uptime_s: int = Field(ge=0)
    cpu_pct: float = Field(ge=0)
    load1: float = Field(ge=0)
    mem_pct: float = Field(ge=0)
    swap_pct: float = Field(ge=0)
    disks: list[DiskIn] = Field(max_length=64)
    net_rx_bps: float = Field(ge=0)
    net_tx_bps: float = Field(ge=0)


class ContainerIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    name: str = Field(min_length=1, max_length=128)
    image: str = Field(default="", max_length=255)
    state: str = Field(default="", max_length=32)
    health: Literal["healthy", "unhealthy", "starting", "none"] = "none"
    status: str = Field(default="", max_length=255)


class UnitIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    name: str = Field(min_length=1, max_length=128)
    active: str = Field(max_length=32)
    sub: str = Field(default="", max_length=32)


class UpdateItemIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    package: str = Field(min_length=1, max_length=255)
    current_version: str = Field(default="", max_length=128)
    new_version: str = Field(default="", max_length=128)
    security: bool = False


class UpdatesIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    manager: Literal["apt", "dnf", "none"]
    checked_at: datetime
    items: list[UpdateItemIn] = Field(default=[], max_length=500)


class CertIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    host: str = Field(min_length=1, max_length=253)
    port: int = Field(ge=1, le=65535)
    expires_at: datetime | None = None
    days_left: int | None = None
    issuer: str | None = Field(default=None, max_length=255)
    subject: str | None = Field(default=None, max_length=255)
    error: str | None = Field(default=None, max_length=200)


class RemoteCheckIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    key: str = Field(min_length=1, max_length=300)
    kind: Literal["tcp", "http"]
    target: str = Field(min_length=1, max_length=255)
    port: int | None = Field(default=None, ge=1, le=65535)
    expect_status: int | None = Field(default=None, ge=100, le=599)
    keyword: str | None = Field(default=None, min_length=1, max_length=255)
    state: Literal["up", "down"]
    latency_ms: float | None = Field(default=None, ge=0)
    detail: str = Field(default="", max_length=200)


class HardwareIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    cpu_model: str | None = Field(default=None, max_length=120)
    cpu_cores: int | None = Field(default=None, ge=1, le=1024)
    cpu_threads: int | None = Field(default=None, ge=1, le=1024)
    ram_installed_gb: float | None = Field(default=None, ge=0, le=16384)
    storage: list[StorageIn] = Field(default=[], max_length=64)
    nics: list[NicIn] = Field(default=[], max_length=64)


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
    backlog: list[BacklogIn] = Field(default=[], max_length=50)
    errors: list[Annotated[str, Field(max_length=200)]] = Field(default=[], max_length=10)
    containers: list[ContainerIn] | None = Field(default=None, max_length=200)
    units: list[UnitIn] | None = Field(default=None, max_length=100)
    updates: UpdatesIn | None = None
    certs: list[CertIn] | None = Field(default=None, max_length=50)
    checks: list[RemoteCheckIn] | None = Field(default=None, max_length=20)
    hardware: HardwareIn | None = None
    self_update: bool = False


class UpdateOffer(BaseModel):
    version: str
    url: str
    sha256: str


class ReportOut(BaseModel):
    next_in_s: int
    latest_version: str | None = None
    update: UpdateOffer | None = None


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
        agent = Agent(
            token_id=token.id,
            agent_uid=body.agent_uid,
            name=agents.unique_name(session, body.name or body.hostname),
        )
        session.add(agent)
    elif body.name and body.name != agent.name:
        agent.name = agents.unique_name(session, body.name, exclude_id=agent.id)
    if body.machine_id:
        agent.machine_id = body.machine_id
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
        agent_id=agent.id,
        node_id=node.id,
        interval_s=agent.interval_s,
        server_time=now,
        latest_version=latest_version(),
    )


def _merge_tags(*lists: list[str]) -> list[str]:
    out: list[str] = []
    for tags in lists:
        for tag in tags:
            tag = tag.strip()
            if tag and tag not in out:
                out.append(tag)
    return out


@router.post("/enroll-key", status_code=201, response_model=EnrollKeyOut)
def enroll_with_key(body: EnrollKeyIn, key: EnrolmentKeyDep, session: SessionDep) -> EnrollKeyOut:
    wait = _take_slot(("key", key.id), get_settings().agent_rate_per_min, time.monotonic())
    if wait is not None:
        raise HTTPException(
            status_code=429, detail="Too many enrolments", headers={"Retry-After": str(wait)}
        )
    now = datetime.now(UTC)
    expires = key.expires_at
    if expires is not None:
        expires = expires.replace(tzinfo=UTC) if expires.tzinfo is None else expires
        if expires <= now:
            raise HTTPException(status_code=403, detail="Enrolment key expired")
    existing = session.scalar(select(Agent).where(Agent.agent_uid == body.agent_uid))
    reinstall = existing is not None and existing.machine_id == body.machine_id
    if not reinstall and key.max_uses is not None and key.uses >= key.max_uses:
        raise HTTPException(status_code=403, detail="Enrolment key used up")

    secret = new_secret(TOKEN_PREFIX)
    name = existing.name if reinstall and existing is not None else None
    if name is None:
        name = agents.unique_name(session, body.name or body.hostname)
    token = AgentToken(
        name=name[:80],
        token_hash=hash_secret(secret),
        prefix=secret[len(TOKEN_PREFIX) :][:8],
        canvas_id=key.canvas_id,
        enrolment_key_id=key.id,
        tags=_merge_tags(list(key.tags or []), body.tags),
        last_used_at=now,
    )
    session.add(token)
    session.flush()
    if reinstall and existing is not None:
        agent = existing
        old = session.get(AgentToken, agent.token_id)
        if old is not None:
            old.revoked = True
        agent.token_id = token.id
        if body.name:
            agent.name = agents.unique_name(session, body.name, exclude_id=agent.id)
    else:
        cloned = existing is not None
        agent = Agent(
            token_id=token.id,
            agent_uid=secrets.token_hex(16) if cloned else body.agent_uid,
            machine_id=body.machine_id,
            name=name,
        )
        session.add(agent)
        key.uses += 1
    agent.machine_id = body.machine_id
    agent.hostname = body.hostname
    agent.os = body.os
    agent.kernel = body.kernel
    agent.version = body.version
    agent.interval_s = body.interval_s
    key.last_used_at = now
    session.flush()
    try:
        node = agents.ensure_node(session, agent)
    except ValueError as exc:
        session.rollback()
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return EnrollKeyOut(
        agent_id=agent.id,
        node_id=node.id,
        agent_uid=agent.agent_uid,
        token=secret,
        interval_s=agent.interval_s,
        server_time=now,
        cloned=existing is not None and not reinstall,
        latest_version=latest_version(),
    )


@router.post("/report", status_code=202, response_model=ReportOut)
async def report(request: Request, token: AgentTokenDep, session: SessionDep) -> ReportOut:
    settings = get_settings()
    wait = _take_slot(("token", token.id), settings.agent_rate_per_min, time.monotonic())
    if wait is not None:
        raise HTTPException(
            status_code=429, detail="Too many reports", headers={"Retry-After": str(wait)}
        )
    busy = get_limiter().take()
    if busy is not None:
        retry = max(1, math.ceil(busy) + random.randint(0, 2))
        raise HTTPException(
            status_code=429, detail="Server busy", headers={"Retry-After": str(retry)}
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
    found = update_offer(body.version, body.self_update, agent.agent_uid, rollout_pct(session)[0])
    offer = (
        UpdateOffer(version=found.version, url=found.url, sha256=found.sha256) if found else None
    )
    return ReportOut(
        next_in_s=jittered_interval(agent.interval_s, settings.agent_jitter_pct),
        latest_version=latest_version(),
        update=offer,
    )
