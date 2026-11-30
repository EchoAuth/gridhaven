from typing import Annotated, TypeVar

from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

from gridhaven.auth import SESSION_COOKIE, read_session
from gridhaven.config import get_settings
from gridhaven.db import Base, get_session
from gridhaven.models import User

SessionDep = Annotated[Session, Depends(get_session)]


def current_user(request: Request, session: SessionDep) -> User:
    value = request.cookies.get(SESSION_COOKIE)
    user_id = read_session(value, get_settings()) if value else None
    user = session.get(User, user_id) if user_id is not None else None
    if user is None or read_session(value, get_settings(), user) != user.id:
        raise HTTPException(status_code=401, detail="Not authenticated")
    return user


UserDep = Annotated[User, Depends(current_user)]

M = TypeVar("M", bound=Base)


def get_or_404(session: Session, model: type[M], id_: int) -> M:  # noqa: UP047
    obj = session.get(model, id_)
    if obj is None:
        raise HTTPException(status_code=404, detail=f"{model.__name__} {id_} not found")
    return obj


def unprocessable(message: str) -> HTTPException:
    return HTTPException(status_code=422, detail=message)
