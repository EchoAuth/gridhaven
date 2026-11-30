from fastapi import APIRouter

from gridhaven import __version__
from gridhaven.config import get_settings

router = APIRouter()


@router.get("/meta")
def meta() -> dict[str, str]:
    return {"app_name": get_settings().app_name, "version": __version__}
