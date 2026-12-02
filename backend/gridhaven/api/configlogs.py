"""Config snapshots (deduped by hash, diffable) and per-device log lines."""

import hashlib
from datetime import UTC, datetime
from email import policy
from email.parser import BytesParser
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Request, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from gridhaven.api.deps import SessionDep, UserDep, get_or_404, unprocessable
from gridhaven.api.ops import _ingest_source
from gridhaven.config import get_settings
from gridhaven.configlogs.diff import diff_stats, unified_diff
from gridhaven.configlogs.retention import prune_logs
from gridhaven.configlogs.syslog import parse_line
from gridhaven.db import utcnow
from gridhaven.models import ConfigSnapshot, LogEntry, Node
from gridhaven.schemas.configlogs import (
    ConfigCreateResult,
    ConfigDiff,
    ConfigSnapshotCreate,
    ConfigSnapshotDetail,
    ConfigSnapshotOut,
    ConfigSnapshotUpdate,
    LogBatch,
    LogEntryOut,
    LogIngestResult,
    LogLine,
)

router = APIRouter()

CanvasQ = Annotated[int | None, Query()]
NodeQ = Annotated[int | None, Query()]
MAX_LINES = 2000


def _now() -> datetime:
    return utcnow()


def _utc(dt: datetime) -> datetime:
    return (dt if dt.tzinfo else dt.replace(tzinfo=UTC)).astimezone(UTC)


def _label(session: Session, node_id: int) -> str:
    node = session.get(Node, node_id)
    return node.label if node else ""


# --- configs -----------------------------------------------------------------------------


def _out(row: ConfigSnapshot, label: str) -> ConfigSnapshotOut:
    out = ConfigSnapshotOut.model_validate(row)
    out.node_label = label
    return out


def _detail(row: ConfigSnapshot, label: str) -> ConfigSnapshotDetail:
    out = ConfigSnapshotDetail.model_validate(row)
    out.node_label = label
    return out


@router.get("/configs", response_model=list[ConfigSnapshotOut], tags=["configs"])
def list_configs(
    session: SessionDep,
    canvas_id: CanvasQ = None,
    node_id: NodeQ = None,
    name: Annotated[str | None, Query()] = None,
) -> list[ConfigSnapshotOut]:
    stmt = (
        select(ConfigSnapshot, Node.label)
        .join(Node, Node.id == ConfigSnapshot.node_id)
        .order_by(ConfigSnapshot.created_at.desc(), ConfigSnapshot.id.desc())
    )
    if canvas_id is not None:
        stmt = stmt.where(Node.canvas_id == canvas_id)
    if node_id is not None:
        stmt = stmt.where(ConfigSnapshot.node_id == node_id)
    if name is not None:
        stmt = stmt.where(ConfigSnapshot.name == name)
    return [_out(row, label) for row, label in session.execute(stmt)]


@router.get("/configs/diff", response_model=ConfigDiff, tags=["configs"])
def diff_configs(a: int, b: int, session: SessionDep) -> ConfigDiff:
    left = get_or_404(session, ConfigSnapshot, a)
    right = get_or_404(session, ConfigSnapshot, b)
    la, lb = _label(session, left.node_id), _label(session, right.node_id)
    text = unified_diff(
        left.content,
        right.content,
        f"{la}/{left.name} #{left.id}",
        f"{lb}/{right.name} #{right.id}",
    )
    stats = diff_stats(text)
    return ConfigDiff(
        a=_out(left, la),
        b=_out(right, lb),
        diff=text,
        added=stats["added"],
        removed=stats["removed"],
        identical=left.content == right.content,
    )


@router.get("/configs/{config_id}", response_model=ConfigSnapshotDetail, tags=["configs"])
def get_config(config_id: int, session: SessionDep) -> ConfigSnapshotDetail:
    row = get_or_404(session, ConfigSnapshot, config_id)
    return _detail(row, _label(session, row.node_id))


def _store(
    session: Session,
    response: Response,
    node_id: int,
    name: str,
    content: str,
    notes: str,
    source: str,
) -> ConfigCreateResult:
    get_or_404(session, Node, node_id)
    if "\x00" in content:
        raise unprocessable("content must not contain NUL bytes")
    try:
        data = content.encode("utf-8")
    except UnicodeEncodeError as exc:
        raise unprocessable("content is not valid UTF-8") from exc
    if len(data) > get_settings().config_max_bytes:
        raise HTTPException(status_code=413, detail="config is too large")
    digest = hashlib.sha256(data).hexdigest()
    label = _label(session, node_id)
    newest = session.scalar(
        select(ConfigSnapshot)
        .where(ConfigSnapshot.node_id == node_id, ConfigSnapshot.name == name)
        .order_by(ConfigSnapshot.created_at.desc(), ConfigSnapshot.id.desc())
        .limit(1)
    )
    if newest is not None and newest.sha256 == digest:
        response.status_code = 200
        return ConfigCreateResult(snapshot=_out(newest, label), created=False)
    row = ConfigSnapshot(
        node_id=node_id,
        name=name,
        content=content,
        sha256=digest,
        size_bytes=len(data),
        source=source,
        notes=notes,
        created_at=_now(),
    )
    session.add(row)
    session.commit()
    session.refresh(row)
    response.status_code = 201
    return ConfigCreateResult(snapshot=_out(row, label), created=True)


@router.post(
    "/nodes/{node_id}/configs",
    response_model=ConfigCreateResult,
    status_code=201,
    tags=["configs"],
)
def create_config(
    node_id: int,
    body: ConfigSnapshotCreate,
    response: Response,
    session: SessionDep,
    _user: UserDep,
) -> ConfigCreateResult:
    name = body.name.strip()
    if not name:
        raise unprocessable("name must not be blank")
    return _store(session, response, node_id, name, body.content, body.notes, body.source)


def _form_parts(content_type: str, body: bytes) -> dict[str, tuple[str | None, bytes]]:
    head = b"Content-Type: " + content_type.encode("latin-1", "replace") + b"\r\n\r\n"
    msg = BytesParser(policy=policy.HTTP).parsebytes(head + body)
    if not msg.is_multipart():
        raise unprocessable("expected multipart/form-data")
    parts: dict[str, tuple[str | None, bytes]] = {}
    for part in msg.iter_parts():
        field = part.get_param("name", header="content-disposition")
        if isinstance(field, str):
            payload = part.get_payload(decode=True) or b""
            parts[field] = (part.get_filename(), bytes(payload))
    return parts


@router.post(
    "/nodes/{node_id}/configs/upload",
    response_model=ConfigCreateResult,
    status_code=201,
    tags=["configs"],
)
async def upload_config(
    node_id: int,
    request: Request,
    response: Response,
    session: SessionDep,
    _user: UserDep,
) -> ConfigCreateResult:
    get_or_404(session, Node, node_id)
    limit = get_settings().config_max_bytes
    # Allow a little for the multipart framing before reading the whole body.
    if int(request.headers.get("content-length") or 0) > limit + 4096:
        raise HTTPException(status_code=413, detail="config is too large")
    parts = _form_parts(request.headers.get("content-type", ""), await request.body())
    if "file" not in parts:
        raise unprocessable("file is required")
    raw = parts["file"][1]
    if len(raw) > limit:
        raise HTTPException(status_code=413, detail="config is too large")
    try:
        content = raw.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise unprocessable("file is not valid UTF-8") from exc
    name = parts["name"][1].decode("utf-8", "replace").strip() if "name" in parts else ""
    return _store(session, response, node_id, name or "running", content, "", "manual")


@router.patch("/configs/{config_id}", response_model=ConfigSnapshotOut, tags=["configs"])
def update_config(
    config_id: int, body: ConfigSnapshotUpdate, session: SessionDep, _user: UserDep
) -> ConfigSnapshotOut:
    row = get_or_404(session, ConfigSnapshot, config_id)
    changes = body.model_dump(exclude_unset=True)
    for field, value in changes.items():
        if value is None:
            raise unprocessable(f"{field} cannot be null")
        setattr(row, field, value.strip() if field == "name" else value)
    session.commit()
    session.refresh(row)
    return _out(row, _label(session, row.node_id))


@router.delete("/configs/{config_id}", status_code=204, tags=["configs"])
def delete_config(config_id: int, session: SessionDep, _user: UserDep) -> Response:
    session.delete(get_or_404(session, ConfigSnapshot, config_id))
    session.commit()
    return Response(status_code=204)


# --- logs --------------------------------------------------------------------------------


@router.get("/logs", response_model=list[LogEntryOut], tags=["logs"])
def list_logs(
    session: SessionDep,
    canvas_id: CanvasQ = None,
    node_id: NodeQ = None,
    severity_max: Annotated[int | None, Query(ge=0, le=7)] = None,
    q: Annotated[str | None, Query()] = None,
    app: Annotated[str | None, Query()] = None,
    since: Annotated[datetime | None, Query()] = None,
    before_id: Annotated[int | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=1000)] = 200,
) -> list[LogEntryOut]:
    stmt = select(LogEntry, Node.label).join(Node, Node.id == LogEntry.node_id)
    if canvas_id is not None:
        stmt = stmt.where(Node.canvas_id == canvas_id)
    if node_id is not None:
        stmt = stmt.where(LogEntry.node_id == node_id)
    if severity_max is not None:
        stmt = stmt.where(LogEntry.severity <= severity_max)
    if q:
        escaped = q.lower().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        stmt = stmt.where(LogEntry.message.ilike(f"%{escaped}%", escape="\\"))
    if app:
        stmt = stmt.where(LogEntry.app == app)
    if since is not None:
        stmt = stmt.where(LogEntry.ts >= _utc(since))
    if before_id is not None:
        stmt = stmt.where(LogEntry.id < before_id)
    stmt = stmt.order_by(LogEntry.id.desc()).limit(limit)
    result = []
    for row, label in session.execute(stmt):
        out = LogEntryOut.model_validate(row)
        out.node_label = label
        result.append(out)
    return result


def _add_lines(
    session: Session, node_id: int, source: str, lines: list[LogLine]
) -> LogIngestResult:
    now = _now()
    for line in lines:
        session.add(
            LogEntry(
                node_id=node_id,
                ts=_utc(line.ts) if line.ts else now,
                received_at=now,
                severity=line.severity,
                facility=line.facility,
                app=line.app,
                host=line.host,
                message=line.message,
                source=source,
            )
        )
    session.flush()
    pruned = prune_logs(session, now, node_id)
    return LogIngestResult(accepted=len(lines), pruned=pruned)


@router.post("/nodes/{node_id}/logs", response_model=LogIngestResult, tags=["logs"])
def ingest_logs(
    node_id: int, body: LogBatch, session: SessionDep, _user: UserDep
) -> LogIngestResult:
    source = _ingest_source(session, node_id, body.source)
    return _add_lines(session, node_id, source, body.entries)


@router.post("/nodes/{node_id}/logs/raw", response_model=LogIngestResult, tags=["logs"])
async def ingest_raw_logs(
    node_id: int,
    request: Request,
    session: SessionDep,
    _user: UserDep,
    source: Annotated[str, Query(max_length=32)] = "syslog",
) -> LogIngestResult:
    source = _ingest_source(session, node_id, source)
    text = (await request.body()).decode("utf-8", "replace")
    raw = [ln for ln in text.splitlines() if ln.strip()]
    if len(raw) > MAX_LINES:
        raise unprocessable(f"at most {MAX_LINES} lines per request")
    now = _now()
    lines = []
    for ln in raw:
        p = parse_line(ln, now)
        lines.append(
            LogLine(
                ts=p.ts,
                severity=p.severity,
                facility=p.facility,
                app=p.app[:64],
                host=p.host[:255],
                message=p.message or ln.strip(),
            )
        )
    return _add_lines(session, node_id, source, lines)


@router.delete("/nodes/{node_id}/logs", status_code=204, tags=["logs"])
def clear_logs(node_id: int, session: SessionDep, _user: UserDep) -> Response:
    get_or_404(session, Node, node_id)
    session.query(LogEntry).filter(LogEntry.node_id == node_id).delete()
    session.commit()
    return Response(status_code=204)
