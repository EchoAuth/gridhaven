import json

from fastapi import APIRouter, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from gridhaven.api.deps import SessionDep, UserDep, get_or_404, unprocessable
from gridhaven.crypto import encrypt
from gridhaven.models import Node, SnmpConfig
from gridhaven.schemas.snmp import PollResult, SnmpConfigIn, SnmpConfigOut, SnmpTestResult
from gridhaven.snmp import poller
from gridhaven.snmp.poller import SetupError

# Every route needs a real user: a read-only share principal must not see even the settings.
router = APIRouter(prefix="/nodes/{node_id}/snmp", tags=["snmp"])


def _config(session: Session, node_id: int) -> SnmpConfig:
    get_or_404(session, Node, node_id)
    cfg = session.scalar(select(SnmpConfig).where(SnmpConfig.node_id == node_id))
    if cfg is None:
        raise HTTPException(status_code=404, detail="SNMP is not configured for this node")
    return cfg


def _out(cfg: SnmpConfig) -> SnmpConfigOut:
    out = SnmpConfigOut.model_validate(cfg)
    out.has_secret = bool(cfg.secret_enc)
    return out


def _stored(cfg: SnmpConfig | None) -> dict[str, str]:
    if cfg is None or not cfg.secret_enc:
        return {}
    try:
        return poller.secrets_of(cfg)
    except SetupError:
        return {}  # unreadable: the caller must supply fresh secrets


def _merge_secrets(body: SnmpConfigIn, cfg: SnmpConfig | None) -> tuple[dict[str, str], str]:
    old = _stored(cfg)
    if body.version == "2c":
        community = body.community or old.get("community")
        if not community:
            raise unprocessable("community is required")
        return {"community": community}, ""
    user = body.v3_user or (cfg.v3_user if cfg and cfg.version == "3" else "")
    if not user:
        raise unprocessable("v3_user is required")
    if body.v3_auth_proto == "none" and body.v3_priv_proto != "none":
        raise unprocessable("v3_priv_proto needs an auth protocol")
    secrets: dict[str, str] = {}
    if body.v3_auth_proto != "none":
        key = body.v3_auth_key or old.get("auth_key")
        if not key:
            raise unprocessable("v3_auth_key is required")
        secrets["auth_key"] = key
    if body.v3_priv_proto != "none":
        key = body.v3_priv_key or old.get("priv_key")
        if not key:
            raise unprocessable("v3_priv_key is required")
        secrets["priv_key"] = key
    return secrets, user


@router.get("", response_model=SnmpConfigOut)
def get_snmp(node_id: int, session: SessionDep, _user: UserDep) -> SnmpConfigOut:
    return _out(_config(session, node_id))


@router.put("", response_model=SnmpConfigOut)
def put_snmp(
    node_id: int, body: SnmpConfigIn, session: SessionDep, _user: UserDep
) -> SnmpConfigOut:
    get_or_404(session, Node, node_id)
    cfg = session.scalar(select(SnmpConfig).where(SnmpConfig.node_id == node_id))
    secrets, user = _merge_secrets(body, cfg)
    if cfg is None:
        cfg = SnmpConfig(node_id=node_id)
        session.add(cfg)
    cfg.enabled = body.enabled
    cfg.version = body.version
    cfg.host = body.host
    cfg.port = body.port
    cfg.interval_s = body.interval_s
    cfg.timeout_s = body.timeout_s
    cfg.v3_user = user
    cfg.v3_auth_proto = body.v3_auth_proto
    cfg.v3_priv_proto = body.v3_priv_proto
    cfg.secret_enc = encrypt(json.dumps(secrets))
    session.commit()
    return _out(cfg)


@router.delete("", status_code=204)
def delete_snmp(node_id: int, session: SessionDep, _user: UserDep) -> Response:
    session.delete(_config(session, node_id))
    session.commit()
    return Response(status_code=204)


@router.post("/test", response_model=SnmpTestResult)
async def test_snmp(node_id: int, session: SessionDep, _user: UserDep) -> SnmpTestResult:
    cfg = _config(session, node_id)
    node = get_or_404(session, Node, node_id)
    return await poller.probe_config(session, node, cfg)


@router.post("/poll", response_model=PollResult)
async def poll_snmp(node_id: int, session: SessionDep, _user: UserDep) -> PollResult:
    _config(session, node_id)
    node = session.get(Node, node_id)
    if node is None or node.model_slug is None:
        raise HTTPException(status_code=409, detail="Node has no device model")
    return await poller.poll_node(session, node)
