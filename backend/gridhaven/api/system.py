import platform
import time
from datetime import UTC, datetime

from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy.engine import make_url

from gridhaven import __version__
from gridhaven.api.deps import UserDep
from gridhaven.config import get_settings
from gridhaven.tunnel import TunnelStateName, tunnel_status

router = APIRouter(prefix="/system", tags=["system"])

STARTED_MONO = time.monotonic()
STARTED_AT = datetime.now(UTC)


class TunnelOut(BaseModel):
    configured: bool
    state: TunnelStateName
    connections: int | None = None
    metrics_url: str | None = None
    detail: str | None = None
    checked_at: datetime


class SystemOut(BaseModel):
    app_name: str
    version: str
    python: str
    database: str
    data_dir: str
    checks_enabled: bool
    uptime_s: int
    started_at: datetime
    tunnel: TunnelOut


@router.get("", response_model=SystemOut)
async def get_system(_user: UserDep) -> SystemOut:
    settings = get_settings()
    tunnel = await tunnel_status(settings)
    uptime = max(0.0, time.monotonic() - STARTED_MONO)
    return SystemOut(
        app_name=settings.app_name,
        version=__version__,
        python=platform.python_version(),
        database=make_url(settings.db_url).get_backend_name(),
        data_dir=str(settings.data_dir),
        checks_enabled=settings.checks_enabled,
        uptime_s=int(uptime),
        started_at=STARTED_AT,
        tunnel=TunnelOut(**tunnel.model_dump()),
    )
