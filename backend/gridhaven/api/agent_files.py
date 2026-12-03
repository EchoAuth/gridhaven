"""Unauthenticated downloads of the agent bundle and its installer."""

from pathlib import Path

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse

from gridhaven.config import get_settings

router = APIRouter(prefix="/agent", include_in_schema=False)

_FILES = {
    "install.sh": "text/x-shellscript; charset=utf-8",
    "gridhaven-agent.mjs": "text/javascript; charset=utf-8",
    "gridhaven-agent.mjs.sha256": "text/plain; charset=utf-8",
}


def _serve(name: str) -> FileResponse:
    dist: Path | None = get_settings().agent_dist_dir
    path = dist / name if dist else None
    if path is None or not path.is_file():
        raise HTTPException(status_code=404, detail="agent bundle not built")
    return FileResponse(path, media_type=_FILES[name], headers={"Cache-Control": "no-cache"})


@router.get("/install.sh")
def install_script() -> FileResponse:
    return _serve("install.sh")


@router.get("/gridhaven-agent.mjs")
def bundle() -> FileResponse:
    return _serve("gridhaven-agent.mjs")


@router.get("/gridhaven-agent.mjs.sha256")
def bundle_sha256() -> FileResponse:
    return _serve("gridhaven-agent.mjs.sha256")
