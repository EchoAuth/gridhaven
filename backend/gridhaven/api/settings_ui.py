from typing import Literal, get_args

from fastapi import APIRouter
from pydantic import BaseModel

from gridhaven.api.deps import SessionDep, UserDep
from gridhaven.models import Setting

THEME_IDS = (
    "graphite",
    "paper",
    "blueprint",
    "phosphor",
    "dusk",
    "slate-contrast",
    "ink",
    "system",
)
ThemeLiteral = Literal[
    "graphite", "paper", "blueprint", "phosphor", "dusk", "slate-contrast", "ink", "system"
]
assert get_args(ThemeLiteral) == THEME_IDS

THEME_KEY = "ui.theme"

router = APIRouter(prefix="/settings", tags=["settings"])


class UiSettings(BaseModel):
    theme: ThemeLiteral


@router.get("/ui")
def get_ui(_user: UserDep, session: SessionDep) -> UiSettings:
    row = session.get(Setting, THEME_KEY)
    value = row.value_json if row is not None else None
    return UiSettings(theme=value if isinstance(value, str) and value in THEME_IDS else "system")  # type: ignore[arg-type]


@router.put("/ui")
def put_ui(body: UiSettings, _user: UserDep, session: SessionDep) -> UiSettings:
    row = session.get(Setting, THEME_KEY)
    if row is None:
        session.add(Setting(key=THEME_KEY, value_json=body.theme))
    else:
        row.value_json = body.theme
    session.commit()
    return body
