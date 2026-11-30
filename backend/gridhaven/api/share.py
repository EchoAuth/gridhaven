from datetime import UTC, datetime

from fastapi import APIRouter, Response
from sqlalchemy.orm import Session

from gridhaven.api.deps import SHARE_KEY, SessionDep, UserDep
from gridhaven.auth import hash_secret, new_secret
from gridhaven.models import Setting

router = APIRouter(prefix="/share", tags=["share"])


def _current(session: Session) -> dict[str, str] | None:
    row = session.get(Setting, SHARE_KEY)
    if row is None or not isinstance(row.value_json, dict) or not row.value_json.get("key_hash"):
        return None
    return row.value_json


@router.get("")
def get_share(_user: UserDep, session: SessionDep) -> dict[str, object]:
    cur = _current(session)
    return {"enabled": cur is not None, "created_at": cur["created_at"] if cur else None}


@router.post("", status_code=201)
def enable_share(_user: UserDep, session: SessionDep) -> dict[str, object]:
    key = new_secret("ghs_")
    created = datetime.now(UTC).isoformat()
    value = {"key_hash": hash_secret(key), "created_at": created}
    row = session.get(Setting, SHARE_KEY)
    if row is None:
        session.add(Setting(key=SHARE_KEY, value_json=value))
    else:
        row.value_json = value
    session.commit()
    return {"enabled": True, "created_at": created, "key": key}


@router.delete("", status_code=204)
def disable_share(_user: UserDep, session: SessionDep) -> Response:
    row = session.get(Setting, SHARE_KEY)
    if row is not None:
        session.delete(row)
        session.commit()
    return Response(status_code=204)
