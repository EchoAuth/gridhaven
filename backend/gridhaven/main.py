from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import APIRouter, FastAPI, HTTPException
from fastapi.responses import FileResponse

from gridhaven.api import health, meta
from gridhaven.config import get_settings
from gridhaven.db import SessionLocal, get_engine
from gridhaven.migrate import upgrade_to_head
from gridhaven.seed import seed_demo

DEFAULT_STATIC_DIR = Path(__file__).resolve().parents[2] / "frontend" / "dist"


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    upgrade_to_head(settings.db_url)
    if settings.seed_demo:
        with SessionLocal(bind=get_engine(settings.db_url)) as session:
            seed_demo(session)
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        lifespan=lifespan,
        title=settings.app_name,
        docs_url="/api/docs",
        openapi_url="/api/openapi.json",
        redoc_url=None,
    )

    api = APIRouter(prefix="/api")
    api.include_router(health.router)
    api.include_router(meta.router)
    app.include_router(api)

    static_dir = settings.static_dir or DEFAULT_STATIC_DIR
    index = static_dir / "index.html"
    if index.is_file():
        root = static_dir.resolve()

        @app.get("/{path:path}", include_in_schema=False)
        def spa(path: str) -> FileResponse:
            if path == "api" or path.startswith("api/"):
                raise HTTPException(status_code=404, detail="Not Found")
            candidate = (root / path).resolve()
            if path and candidate.is_file() and candidate.is_relative_to(root):
                return FileResponse(candidate)
            return FileResponse(index)

    return app
