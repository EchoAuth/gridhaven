from typing import Annotated, TypeVar

from fastapi import Depends, HTTPException
from sqlalchemy.orm import Session

from gridhaven.db import Base, get_session

SessionDep = Annotated[Session, Depends(get_session)]

M = TypeVar("M", bound=Base)


def get_or_404(session: Session, model: type[M], id_: int) -> M:  # noqa: UP047
    obj = session.get(model, id_)
    if obj is None:
        raise HTTPException(status_code=404, detail=f"{model.__name__} {id_} not found")
    return obj


def unprocessable(message: str) -> HTTPException:
    return HTTPException(status_code=422, detail=message)
