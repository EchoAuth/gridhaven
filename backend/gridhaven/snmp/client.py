"""The one place SNMP I/O happens. Read-only: GET-NEXT walks and nothing else, never SET."""

from dataclasses import dataclass
from typing import Protocol


class SnmpError(Exception):
    """A walk failed. The message never contains credentials."""


class SnmpTimeout(SnmpError):
    """The device did not answer."""


class SnmpClient(Protocol):
    async def walk(self, oid: str) -> list[tuple[str, object]]:
        """Return `(oid, value)` for every instance under `oid`; values are int, bytes or str."""
        ...


@dataclass
class ClientConfig:
    host: str
    port: int
    version: str
    timeout_s: float
    v3_user: str = ""
    v3_auth_proto: str = "none"
    v3_priv_proto: str = "none"


class PysnmpClient:
    def __init__(self, cfg: ClientConfig, secrets: dict[str, str]) -> None:
        self.cfg = cfg
        self.secrets = secrets

    def _auth(self):  # type: ignore[no-untyped-def]
        from pysnmp.hlapi.v3arch.asyncio import (
            CommunityData,
            UsmUserData,
            usmAesCfb128Protocol,
            usmAesCfb256Protocol,
            usmHMAC192SHA256AuthProtocol,
            usmHMACSHAAuthProtocol,
            usmNoAuthProtocol,
            usmNoPrivProtocol,
        )

        if self.cfg.version == "2c":
            return CommunityData(self.secrets.get("community", ""), mpModel=1)
        auth = {
            "sha": usmHMACSHAAuthProtocol,
            "sha256": usmHMAC192SHA256AuthProtocol,
        }.get(self.cfg.v3_auth_proto, usmNoAuthProtocol)
        priv = {
            "aes": usmAesCfb128Protocol,
            "aes256": usmAesCfb256Protocol,
        }.get(self.cfg.v3_priv_proto, usmNoPrivProtocol)
        if auth is usmNoAuthProtocol:
            priv = usmNoPrivProtocol
        return UsmUserData(
            self.cfg.v3_user,
            authKey=self.secrets.get("auth_key") if auth is not usmNoAuthProtocol else None,
            privKey=self.secrets.get("priv_key") if priv is not usmNoPrivProtocol else None,
            authProtocol=auth,
            privProtocol=priv,
        )

    async def walk(self, oid: str) -> list[tuple[str, object]]:
        from pyasn1.type.univ import Integer
        from pysnmp.hlapi.v3arch.asyncio import (
            ContextData,
            ObjectIdentity,
            ObjectType,
            OctetString,
            SnmpEngine,
            UdpTransportTarget,
            walk_cmd,
        )

        engine = SnmpEngine()
        try:
            target = await UdpTransportTarget.create(
                (self.cfg.host, self.cfg.port), timeout=self.cfg.timeout_s, retries=1
            )
            out: list[tuple[str, object]] = []
            async for err, status, _index, binds in walk_cmd(
                engine,
                self._auth(),
                target,
                ContextData(),
                ObjectType(ObjectIdentity(oid)),
                lexicographicMode=False,
                lookupMib=False,
            ):
                if err:
                    text = str(err)
                    if "timeout" in text.lower() or "no snmp response" in text.lower():
                        raise SnmpTimeout("no response from device")
                    raise SnmpError(text[:120])
                if status:
                    raise SnmpError(str(status.prettyPrint())[:120])
                for name, value in binds:
                    if isinstance(value, OctetString):
                        out.append((str(name), bytes(value)))
                    elif isinstance(value, Integer):
                        out.append((str(name), int(value)))
                    else:
                        out.append((str(name), value.prettyPrint()))
            return out
        except SnmpError:
            raise
        except OSError as exc:
            raise SnmpError(f"network error: {exc.__class__.__name__}") from exc
        finally:
            engine.close_dispatcher()


def make_client(cfg: ClientConfig, secrets: dict[str, str]) -> SnmpClient:
    return PysnmpClient(cfg, secrets)


# Tests monkeypatch this to return a fake that never touches the network.
client_factory = make_client
