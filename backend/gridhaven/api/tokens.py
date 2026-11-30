from datetime import datetime

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import select

from gridhaven.api.deps import SessionDep, UserDep, get_or_404
from gridhaven.auth import hash_secret, new_secret
from gridhaven.models import ApiToken

router = APIRouter(prefix="/tokens", tags=["tokens"])

TOKEN_PREFIX = "gh_"


class TokenCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)


class TokenOut(BaseModel):
    id: int
    name: str
    prefix: str
    created_at: datetime
    last_used_at: datetime | None = None


class TokenCreated(TokenOut):
    token: str


@router.get("", response_model=list[TokenOut])
def list_tokens(_user: UserDep, session: SessionDep) -> list[ApiToken]:
    stmt = (
        select(ApiToken)
        .where(ApiToken.revoked.is_(False))
        .order_by(ApiToken.created_at.desc(), ApiToken.id.desc())
    )
    return list(session.scalars(stmt))


@router.post("", status_code=201, response_model=TokenCreated)
def create_token(body: TokenCreate, _user: UserDep, session: SessionDep) -> dict[str, object]:
    secret = new_secret(TOKEN_PREFIX)
    row = ApiToken(
        name=body.name,
        token_hash=hash_secret(secret),
        prefix=secret[len(TOKEN_PREFIX) :][:8],
    )
    session.add(row)
    session.commit()
    return {
        "id": row.id,
        "name": row.name,
        "prefix": row.prefix,
        "created_at": row.created_at,
        "last_used_at": None,
        "token": secret,
    }


@router.delete("/{token_id}", status_code=204)
def revoke_token(token_id: int, _user: UserDep, session: SessionDep) -> Response:
    row = get_or_404(session, ApiToken, token_id)
    if row.revoked:
        raise HTTPException(status_code=404, detail=f"ApiToken {token_id} not found")
    row.revoked = True
    session.commit()
    return Response(status_code=204)
