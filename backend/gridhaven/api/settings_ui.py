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

PATTERN_IDS = ("theme", "dots", "grid", "lines", "none")
PatternLiteral = Literal["theme", "dots", "grid", "lines", "none"]
assert get_args(PatternLiteral) == PATTERN_IDS

PATTERN_KEY = "ui.canvas_pattern"

LINK_STYLE_IDS = ("curved", "orthogonal")
LinkStyleLiteral = Literal["curved", "orthogonal"]
assert get_args(LinkStyleLiteral) == LINK_STYLE_IDS

LINK_STYLE_KEY = "ui.link_style"

router = APIRouter(prefix="/settings", tags=["settings"])


class UiSettings(BaseModel):
    theme: ThemeLiteral = "system"
    canvas_pattern: PatternLiteral = "theme"
    link_style: LinkStyleLiteral = "curved"


class UiSettingsPatch(BaseModel):
    theme: ThemeLiteral | None = None
    canvas_pattern: PatternLiteral | None = None
    link_style: LinkStyleLiteral | None = None


def _read(session: SessionDep, key: str, allowed: tuple[str, ...], default: str) -> str:
    row = session.get(Setting, key)
    value = row.value_json if row is not None else None
    return value if isinstance(value, str) and value in allowed else default


def _current(session: SessionDep) -> UiSettings:
    return UiSettings(
        theme=_read(session, THEME_KEY, THEME_IDS, "system"),  # type: ignore[arg-type]
        canvas_pattern=_read(session, PATTERN_KEY, PATTERN_IDS, "theme"),  # type: ignore[arg-type]
        link_style=_read(session, LINK_STYLE_KEY, LINK_STYLE_IDS, "curved"),  # type: ignore[arg-type]
    )


def _write(session: SessionDep, key: str, value: str) -> None:
    row = session.get(Setting, key)
    if row is None:
        session.add(Setting(key=key, value_json=value))
    else:
        row.value_json = value


@router.get("/ui")
def get_ui(_user: UserDep, session: SessionDep) -> UiSettings:
    return _current(session)


@router.put("/ui")
def put_ui(body: UiSettingsPatch, _user: UserDep, session: SessionDep) -> UiSettings:
    if body.theme is not None:
        _write(session, THEME_KEY, body.theme)
    if body.canvas_pattern is not None:
        _write(session, PATTERN_KEY, body.canvas_pattern)
    if body.link_style is not None:
        _write(session, LINK_STYLE_KEY, body.link_style)
    session.commit()
    return _current(session)
