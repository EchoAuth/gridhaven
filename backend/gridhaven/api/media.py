import hashlib
from pathlib import PurePosixPath, PureWindowsPath
from typing import Annotated, Literal
from urllib.parse import quote

from fastapi import APIRouter, HTTPException, Query, Request, Response
from sqlalchemy import func, select

from gridhaven import media_files
from gridhaven.api.deps import PrincipalDep, SessionDep, UserDep, get_or_404, unprocessable
from gridhaven.config import get_settings
from gridhaven.models import MediaFile, Node
from gridhaven.schemas.media import MediaFileOut, MediaSummary, MediaUpdate

router = APIRouter(tags=["media"])


def _out(row: MediaFile, node_name: str) -> MediaFileOut:
    return MediaFileOut(
        id=row.id,
        node_id=row.node_id,
        node_name=node_name,
        kind=row.kind,  # type: ignore[arg-type]
        title=row.title,
        original_name=row.original_name,
        mime=row.mime,
        size_bytes=row.size_bytes,
        sha256=row.sha256,
        created_at=row.created_at,
        url=f"/api/media/{row.id}/file",
    )


def _one(session: SessionDep, row: MediaFile) -> MediaFileOut:
    node = session.get(Node, row.node_id)
    return _out(row, node.label if node is not None else "")


@router.get("/media", response_model=list[MediaFileOut])
def list_media(
    session: SessionDep,
    _principal: PrincipalDep,
    node_id: Annotated[int | None, Query()] = None,
    kind: Annotated[Literal["photo", "manual"] | None, Query()] = None,
) -> list[MediaFileOut]:
    stmt = select(MediaFile, Node.label).join(Node, Node.id == MediaFile.node_id)
    if node_id is not None:
        stmt = stmt.where(MediaFile.node_id == node_id)
    if kind is not None:
        stmt = stmt.where(MediaFile.kind == kind)
    stmt = stmt.order_by(MediaFile.created_at.desc(), MediaFile.id.desc())
    return [_out(row, name) for row, name in session.execute(stmt)]


@router.get("/media/summary", response_model=MediaSummary)
def media_summary(session: SessionDep, _principal: PrincipalDep) -> MediaSummary:
    total, size, photos, manuals, devices = session.execute(
        select(
            func.count(MediaFile.id),
            func.coalesce(func.sum(MediaFile.size_bytes), 0),
            func.count(MediaFile.id).filter(MediaFile.kind == "photo"),
            func.count(MediaFile.id).filter(MediaFile.kind == "manual"),
            func.count(func.distinct(MediaFile.node_id)),
        )
    ).one()
    return MediaSummary(
        total_files=total,
        total_bytes=int(size),
        photos=photos,
        manuals=manuals,
        devices_with_media=devices,
    )


async def _read_capped(request: Request, cap: int) -> bytes:
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > cap:
        raise HTTPException(status_code=413, detail=f"file is larger than {cap} bytes")
    chunks: list[bytes] = []
    size = 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > cap:
            raise HTTPException(status_code=413, detail=f"file is larger than {cap} bytes")
        chunks.append(chunk)
    return b"".join(chunks)


def _base_name(filename: str) -> str:
    name = PureWindowsPath(PurePosixPath(filename).name).name
    return "".join(c for c in name if c.isprintable()).strip()[:255]


@router.post("/media", response_model=MediaFileOut, status_code=201)
async def upload_media(
    request: Request,
    response: Response,
    session: SessionDep,
    _user: UserDep,
    node_id: Annotated[int, Query()],
    title: Annotated[str | None, Query(max_length=200)] = None,
    filename: Annotated[str | None, Query(max_length=1000)] = None,
) -> MediaFileOut:
    node = session.get(Node, node_id)
    if node is None:
        raise HTTPException(status_code=404, detail=f"Node {node_id} not found")
    mime = request.headers.get("content-type", "").split(";")[0].strip().lower()
    if mime not in media_files.ALLOWED:
        raise HTTPException(
            status_code=415,
            detail="Content-Type must be image/png, image/jpeg, image/webp or application/pdf",
        )
    settings = get_settings()
    data = await _read_capped(request, settings.media_max_bytes)
    if not data:
        raise unprocessable("request body is empty")
    if media_files.sniff(data) != mime:
        raise HTTPException(status_code=415, detail=f"body is not a {mime} file")
    ext = media_files.ALLOWED[mime]
    digest = hashlib.sha256(data).hexdigest()
    existing = session.scalar(
        select(MediaFile).where(MediaFile.node_id == node.id, MediaFile.sha256 == digest)
    )
    if existing is not None:
        response.status_code = 200
        return _out(existing, node.label)
    original = _base_name(filename or "") or f"upload.{ext}"
    stem = original.rsplit(".", 1)[0] if "." in original.strip(".") else original
    clean_title = (title or "").strip() or stem.strip()[:200] or "Untitled"
    stored = media_files.store(settings.data_dir, node.id, ext, data)
    row = MediaFile(
        node_id=node.id,
        kind="manual" if mime == "application/pdf" else "photo",
        title=clean_title,
        original_name=original,
        mime=mime,
        size_bytes=len(data),
        sha256=digest,
        stored_name=stored,
    )
    session.add(row)
    try:
        session.commit()
    except Exception:
        session.rollback()
        media_files.remove(settings.data_dir, stored)
        raise
    session.refresh(row)
    return _out(row, node.label)


@router.get("/media/{media_id}", response_model=MediaFileOut)
def get_media(media_id: int, session: SessionDep, _principal: PrincipalDep) -> MediaFileOut:
    return _one(session, get_or_404(session, MediaFile, media_id))


@router.patch("/media/{media_id}", response_model=MediaFileOut)
def update_media(
    media_id: int, body: MediaUpdate, session: SessionDep, _user: UserDep
) -> MediaFileOut:
    row = get_or_404(session, MediaFile, media_id)
    if "title" in body.model_fields_set:
        if body.title is None:
            raise unprocessable("title cannot be null")
        row.title = body.title
    session.commit()
    session.refresh(row)
    return _one(session, row)


def _disposition(name: str) -> str:
    ascii_name = "".join(
        c if c.isascii() and c not in {'"', "\\", ";"} and c.isprintable() else "_" for c in name
    )
    value = f'inline; filename="{ascii_name}"'
    if ascii_name != name:
        value += f"; filename*=UTF-8''{quote(name, safe='')}"
    return value


@router.get("/media/{media_id}/file")
def get_media_file(media_id: int, session: SessionDep, _principal: PrincipalDep) -> Response:
    row = get_or_404(session, MediaFile, media_id)
    data = media_files.read(get_settings().data_dir, row.stored_name)
    if data is None:
        raise HTTPException(status_code=404, detail="media file is missing on disk")
    return Response(
        content=data,
        media_type=row.mime,
        headers={
            "Content-Disposition": _disposition(row.original_name),
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, max-age=3600",
        },
    )


@router.delete("/media/{media_id}", status_code=204)
def delete_media(media_id: int, session: SessionDep, _user: UserDep) -> Response:
    row = get_or_404(session, MediaFile, media_id)
    stored = row.stored_name
    session.delete(row)
    session.commit()
    media_files.remove(get_settings().data_dir, stored)
    return Response(status_code=204)
