from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import select

from gridhaven.api.deps import SessionDep, UserDep, get_or_404
from gridhaven.auth import hash_secret, new_secret
from gridhaven.models import Canvas, EnrolmentKey

router = APIRouter(prefix="/enrolment-keys", tags=["agents"])

KEY_PREFIX = "ghk_"


class EnrolmentKeyCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    canvas_id: int | None = None
    tags: list[str] = Field(default_factory=list, max_length=20)
    expires_at: datetime | None = None
    max_uses: int | None = Field(default=None, ge=1, le=10000)


class EnrolmentKeyOut(BaseModel):
    id: int
    name: str
    prefix: str
    canvas_id: int | None
    tags: list[str]
    expires_at: datetime | None
    max_uses: int | None
    uses: int
    created_at: datetime
    last_used_at: datetime | None
    usable: bool


class EnrolmentKeyCreated(EnrolmentKeyOut):
    key: str


def _utc(value: datetime | None) -> datetime | None:
    return value.replace(tzinfo=UTC) if value is not None and value.tzinfo is None else value


def _out(row: EnrolmentKey, now: datetime) -> EnrolmentKeyOut:
    expires = _utc(row.expires_at)
    usable = (expires is None or expires > now) and (
        row.max_uses is None or row.uses < row.max_uses
    )
    return EnrolmentKeyOut(
        id=row.id,
        name=row.name,
        prefix=row.prefix,
        canvas_id=row.canvas_id,
        tags=list(row.tags or []),
        expires_at=expires,
        max_uses=row.max_uses,
        uses=row.uses,
        created_at=_utc(row.created_at),  # type: ignore[arg-type]
        last_used_at=_utc(row.last_used_at),
        usable=usable,
    )


@router.get("", response_model=list[EnrolmentKeyOut])
def list_enrolment_keys(_user: UserDep, session: SessionDep) -> list[EnrolmentKeyOut]:
    rows = session.scalars(
        select(EnrolmentKey)
        .where(EnrolmentKey.revoked.is_(False))
        .order_by(EnrolmentKey.created_at.desc(), EnrolmentKey.id.desc())
    ).all()
    now = datetime.now(UTC)
    return [_out(r, now) for r in rows]


@router.post("", status_code=201, response_model=EnrolmentKeyCreated)
def create_enrolment_key(
    body: EnrolmentKeyCreate, _user: UserDep, session: SessionDep
) -> EnrolmentKeyCreated:
    now = datetime.now(UTC)
    if body.canvas_id is not None and session.get(Canvas, body.canvas_id) is None:
        raise HTTPException(status_code=422, detail=f"Canvas {body.canvas_id} not found")
    expires = body.expires_at
    if expires is not None:
        expires = _utc(expires)
        if expires <= now:  # type: ignore[operator]
            raise HTTPException(status_code=422, detail="expires_at is in the past")
    secret = new_secret(KEY_PREFIX)
    row = EnrolmentKey(
        name=body.name,
        key_hash=hash_secret(secret),
        prefix=secret[len(KEY_PREFIX) :][:8],
        canvas_id=body.canvas_id,
        tags=[t.strip() for t in body.tags if t.strip()],
        expires_at=expires,
        max_uses=body.max_uses,
    )
    session.add(row)
    session.commit()
    return EnrolmentKeyCreated(**_out(row, now).model_dump(), key=secret)


@router.delete("/{key_id}", status_code=204)
def revoke_enrolment_key(key_id: int, _user: UserDep, session: SessionDep) -> Response:
    row = get_or_404(session, EnrolmentKey, key_id)
    if row.revoked:
        raise HTTPException(status_code=404, detail=f"EnrolmentKey {key_id} not found")
    row.revoked = True
    session.commit()
    return Response(status_code=204)
