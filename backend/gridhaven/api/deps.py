import hmac
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal, TypeVar

from fastapi import Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from gridhaven.auth import SESSION_COOKIE, hash_secret, read_session
from gridhaven.config import get_settings
from gridhaven.db import Base, get_session
from gridhaven.models import ApiToken, Setting, User

SessionDep = Annotated[Session, Depends(get_session)]


SHARE_KEY = "share_link"
TOUCH_INTERVAL = timedelta(minutes=1)
SHARE_PATHS = (
    "/api/canvases",
    "/api/zones",
    "/api/nodes",
    "/api/agents",
    "/api/fleet",
    "/api/hardware",
    "/api/hardware.csv",
    "/api/links",
    "/api/checks",
    "/api/pages",
    "/api/events",
    "/api/floor-plans",
    "/api/media",
)


@dataclass
class Principal:
    kind: Literal["session", "token", "share"]
    user: User | None = None


def _session_user(request: Request, session: Session) -> User | None:
    value = request.cookies.get(SESSION_COOKIE)
    user_id = read_session(value, get_settings()) if value else None
    user = session.get(User, user_id) if user_id is not None else None
    if user is None or read_session(value or "", get_settings(), user) != user.id:
        return None
    return user


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


def _token_user(request: Request, session: Session) -> User | None:
    header = request.headers.get("Authorization", "")
    scheme, _, value = header.partition(" ")
    value = value.strip()
    if scheme.lower() != "bearer" or not value.startswith("gh_"):
        return None
    token = session.scalar(
        select(ApiToken).where(
            ApiToken.token_hash == hash_secret(value), ApiToken.revoked.is_(False)
        )
    )
    if token is None:
        return None
    user = session.scalar(select(User).order_by(User.id).limit(1))
    if user is None:
        return None
    now = datetime.now(UTC)
    if token.last_used_at is None or now - _aware(token.last_used_at) >= TOUCH_INTERVAL:
        token.last_used_at = now
        session.commit()
    return user


def share_key_valid(request: Request, session: Session) -> bool:
    key = request.headers.get("X-Share-Key") or request.query_params.get("share")
    if not key:
        return False
    row = session.get(Setting, SHARE_KEY)
    stored = row.value_json.get("key_hash") if row and isinstance(row.value_json, dict) else None
    if not stored:
        return False
    return hmac.compare_digest(hash_secret(key), str(stored))


def current_principal(request: Request, session: SessionDep) -> Principal:
    user = _session_user(request, session)
    if user is not None:
        return Principal("session", user)
    user = _token_user(request, session)
    if user is not None:
        return Principal("token", user)
    if share_key_valid(request, session):
        return Principal("share")
    raise HTTPException(status_code=401, detail="Not authenticated")


PrincipalDep = Annotated[Principal, Depends(current_principal)]


def current_user(principal: PrincipalDep) -> User:
    if principal.user is None:
        raise HTTPException(status_code=403, detail="Read-only share link")
    return principal.user


UserDep = Annotated[User, Depends(current_user)]


def read_scope(request: Request, principal: PrincipalDep) -> Principal:
    """Router-level rule: a share principal may only GET/HEAD the documentation surface."""
    if principal.kind == "share":
        path = request.url.path
        allowed = any(path == p or path.startswith(p + "/") for p in SHARE_PATHS)
        if request.method not in ("GET", "HEAD") or not allowed:
            raise HTTPException(status_code=403, detail="Read-only share link")
    return principal


ReadDep = Annotated[Principal, Depends(read_scope)]

M = TypeVar("M", bound=Base)


def get_or_404(session: Session, model: type[M], id_: int) -> M:  # noqa: UP047
    obj = session.get(model, id_)
    if obj is None:
        raise HTTPException(status_code=404, detail=f"{model.__name__} {id_} not found")
    return obj


def unprocessable(message: str) -> HTTPException:
    return HTTPException(status_code=422, detail=message)
