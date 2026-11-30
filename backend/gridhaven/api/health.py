from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from gridhaven import __version__
from gridhaven.config import get_settings
from gridhaven.db import get_session

router = APIRouter()


@router.get("/health")
def health(session: Annotated[Session, Depends(get_session)]) -> dict[str, str]:
    session.execute(text("SELECT 1"))
    return {
        "status": "ok",
        "version": __version__,
        "app_name": get_settings().app_name,
        "db": "ok",
    }
