import hmac
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from gridhaven.api.deps import SessionDep, UserDep, share_key_valid
from gridhaven.auth import (
    SESSION_COOKIE,
    cookie_kwargs,
    hash_password,
    make_session,
    read_session,
    verify_password,
)
from gridhaven.auth.throttle import login_throttle
from gridhaven.config import get_settings
from gridhaven.models import User

router = APIRouter(prefix="/auth", tags=["auth"])

Password = Annotated[str, Field(min_length=10, max_length=256)]


class SetupBody(BaseModel):
    username: str = Field(min_length=1, max_length=80)
    password: Password
    setup_token: str = Field(default="", max_length=256)


class LoginBody(BaseModel):
    username: str
    password: str


class PasswordBody(BaseModel):
    current_password: str
    new_password: Password


def _throttle_keys(request: Request, username: str = "") -> list[tuple[str, int]]:
    """Counters a failed attempt feeds: the client address, plus the name as a backstop."""
    limit = get_settings().login_max_failures
    host = request.client.host if request.client else "unknown"
    keys = [(f"ip:{host}", limit)]
    if username:
        keys.append((f"user:{username.strip().lower()}", limit * 4))
    return keys


def _check_throttle(keys: list[tuple[str, int]]) -> None:
    window = get_settings().login_window_s
    wait = max(login_throttle.retry_after(key, limit, window) for key, limit in keys)
    if wait:
        raise HTTPException(
            status_code=429,
            detail="Too many failed attempts. Try again later.",
            headers={"Retry-After": str(wait)},
        )


def _record_failure(keys: list[tuple[str, int]]) -> None:
    for key, _ in keys:
        login_throttle.record_failure(key, get_settings().login_window_s)


def _set_cookie(response: Response, user: User) -> None:
    settings = get_settings()
    response.set_cookie(value=make_session(user, settings), **cookie_kwargs(settings))  # type: ignore[arg-type]


@router.get("/status")
def status(request: Request, session: SessionDep) -> dict[str, object]:
    settings = get_settings()
    count = session.scalar(select(func.count()).select_from(User)) or 0
    user = None
    value = request.cookies.get(SESSION_COOKIE)
    uid = read_session(value, settings) if value else None
    if uid is not None:
        found = session.get(User, uid)
        if found is not None and read_session(value or "", settings, found) == uid:
            user = found
    return {
        "setup_required": count == 0,
        "setup_token_required": count == 0 and bool(settings.setup_token),
        "authenticated": user is not None,
        "username": user.username if user else None,
        "share": user is None and share_key_valid(request, session),
    }


@router.post("/setup", status_code=201)
def setup(
    body: SetupBody, request: Request, response: Response, session: SessionDep
) -> dict[str, str]:
    if (session.scalar(select(func.count()).select_from(User)) or 0) > 0:
        raise HTTPException(status_code=409, detail="Admin already exists")
    expected = get_settings().setup_token
    if expected:
        keys = _throttle_keys(request)
        _check_throttle(keys)
        if not hmac.compare_digest(body.setup_token.encode(), expected.encode()):
            _record_failure(keys)
            raise HTTPException(status_code=403, detail="Invalid setup token")
    user = User(
        username=body.username,
        password_hash=hash_password(body.password),
        last_login_at=datetime.now(UTC),
    )
    session.add(user)
    session.commit()
    _set_cookie(response, user)
    return {"username": user.username}


@router.post("/login")
def login(
    body: LoginBody, request: Request, response: Response, session: SessionDep
) -> dict[str, str]:
    if (session.scalar(select(func.count()).select_from(User)) or 0) == 0:
        raise HTTPException(status_code=409, detail="Setup required")
    keys = _throttle_keys(request, body.username)
    _check_throttle(keys)
    user = session.scalar(select(User).where(User.username == body.username))
    if user is None or not verify_password(user.password_hash, body.password):
        _record_failure(keys)
        raise HTTPException(status_code=401, detail="Invalid username or password")
    for key, _ in keys:
        login_throttle.reset(key)
    user.last_login_at = datetime.now(UTC)
    session.commit()
    _set_cookie(response, user)
    return {"username": user.username}


@router.post("/logout", status_code=204)
def logout(request: Request, session: SessionDep) -> Response:
    """End the session. A valid cookie also bumps the epoch, so a copied cookie stops working."""
    settings = get_settings()
    value = request.cookies.get(SESSION_COOKIE)
    uid = read_session(value, settings) if value else None
    user = session.get(User, uid) if uid is not None else None
    if user is not None and read_session(value or "", settings, user) == uid:
        user.session_epoch += 1
        session.commit()
    response = Response(status_code=204)
    response.delete_cookie(SESSION_COOKIE, path="/")
    return response


@router.post("/password", status_code=204)
def change_password(
    body: PasswordBody, user: UserDep, session: SessionDep, response: Response
) -> Response:
    if not verify_password(user.password_hash, body.current_password):
        raise HTTPException(status_code=401, detail="Current password is incorrect")
    user.password_hash = hash_password(body.new_password)
    session.commit()
    out = Response(status_code=204)
    _set_cookie(out, user)
    return out
