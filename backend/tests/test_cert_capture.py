import asyncio
import datetime as dt
import ssl
import threading
from pathlib import Path
from types import SimpleNamespace

import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID
from fastapi.testclient import TestClient
from sqlalchemy import select

from gridhaven.checks import probes, scheduler
from gridhaven.checks.certs import fetch_cert_info
from gridhaven.checks.probes import ProbeResult, probe_http
from gridhaven.db import SessionLocal, get_engine
from gridhaven.models import Check, CheckState, HealthItem, HealthKind

NOW = dt.datetime(2026, 6, 1, 12, 0, tzinfo=dt.UTC)
EXPIRES = dt.datetime(2027, 1, 15, 8, 30, tzinfo=dt.UTC)


@pytest.fixture
def tls_server(tmp_path: Path):
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "gridhaven.test")])
    cert = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(dt.datetime(2026, 1, 1, tzinfo=dt.UTC))
        .not_valid_after(EXPIRES)
        .sign(key, hashes.SHA256())
    )
    crt, pem = tmp_path / "c.pem", tmp_path / "k.pem"
    crt.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    pem.write_bytes(
        key.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.TraditionalOpenSSL,
            serialization.NoEncryption(),
        )
    )
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain(crt, pem)
    import socket

    srv = socket.socket()
    srv.bind(("127.0.0.1", 0))
    srv.listen(8)
    stop = threading.Event()

    def serve() -> None:
        srv.settimeout(0.2)
        while not stop.is_set():
            try:
                conn, _ = srv.accept()
            except OSError:
                continue
            try:
                with ctx.wrap_socket(conn, server_side=True) as tls:
                    tls.recv(1)
            except OSError:
                pass

    t = threading.Thread(target=serve, daemon=True)
    t.start()
    yield srv.getsockname()[1]
    stop.set()
    t.join(2)
    srv.close()


def test_fetch_cert_info_reads_self_signed(tls_server: int) -> None:
    info = fetch_cert_info("127.0.0.1", tls_server, 3)
    assert info == {
        "expires_at": EXPIRES.isoformat(),
        "issuer": "gridhaven.test",
        "subject": "gridhaven.test",
    }


def test_fetch_cert_info_errors_return_none() -> None:
    assert fetch_cert_info("127.0.0.1", 1, 0.5) is None


@pytest.fixture(autouse=True)
def _reset_limit() -> None:
    probes._cert_last.clear()


def chk(target: str = "https://example.test:8443/x", **kw):
    base = dict(id=7, kind="http", target=target, port=None, expect_status=None, keyword=None)
    return SimpleNamespace(**(base | {"timeout_s": 2} | kw))


async def test_probe_attaches_cert_and_rate_limits(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[tuple] = []

    def fake(host: str, port: int, timeout: float):
        calls.append((host, port, timeout))
        return {"expires_at": EXPIRES.isoformat(), "issuer": "i", "subject": "s"}

    async def fake_http(_check) -> ProbeResult:
        return ProbeResult(CheckState.down, None, "ConnectError")

    monkeypatch.setattr(probes, "fetch_cert_info", fake)
    monkeypatch.setattr(probes, "_probe_http", fake_http)
    clock = {"t": 1000.0}
    monkeypatch.setattr(probes, "_clock", lambda: clock["t"])

    first = await probe_http(chk())
    assert first.state == CheckState.down  # down checks still report a cert
    assert first.cert and first.cert_name == "example.test:8443"
    assert calls == [("example.test", 8443, 2)]

    assert (await probe_http(chk())).cert is None
    clock["t"] += 6 * 3600 - 1
    assert (await probe_http(chk())).cert is None
    clock["t"] += 2
    assert (await probe_http(chk())).cert is not None
    assert len(calls) == 2
    # another check has its own window
    assert (await probe_http(chk(id=8))).cert is not None


async def test_probe_skips_plain_http_and_survives_errors(monkeypatch: pytest.MonkeyPatch) -> None:
    async def fake_http(_check) -> ProbeResult:
        return ProbeResult(CheckState.up, 1.0, "HTTP 200")

    def boom(*_a):
        raise RuntimeError("nope")

    monkeypatch.setattr(probes, "_probe_http", fake_http)
    monkeypatch.setattr(probes, "fetch_cert_info", boom)
    assert (await probe_http(chk("http://example.test/"))).cert is None
    res = await probe_http(chk())
    assert res.state == CheckState.up and res.cert is None


def test_scheduler_upserts_cert_item(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    cid = client.post("/api/canvases", json={"name": "Lab"}).json()["id"]
    nid = client.post(f"/api/canvases/{cid}/nodes", json={"type": "vm", "label": "web"}).json()[
        "id"
    ]
    body = {"kind": "http", "target": "https://web.test:8443/"}
    client.post(f"/api/nodes/{nid}/checks", json=body)

    cert = {"expires_at": (NOW + dt.timedelta(days=10)).isoformat(), "issuer": "CA"}

    async def fake_probe(_check) -> ProbeResult:
        return ProbeResult(CheckState.up, 5.0, "HTTP 200", cert=cert, cert_name="web.test:8443")

    monkeypatch.setattr(scheduler, "run_probe", fake_probe)
    with SessionLocal(bind=get_engine()) as s:
        check = s.scalars(select(Check)).one()
        asyncio.run(scheduler.run_check(s, check, NOW))
        asyncio.run(scheduler.run_check(s, check, NOW + dt.timedelta(days=1)))
        items = list(s.scalars(select(HealthItem)))
    assert len(items) == 1
    item = items[0]
    assert (item.node_id, item.kind, item.name, item.source) == (
        nid,
        HealthKind.cert,
        "web.test:8443",
        "check",
    )
    assert item.state.value == "warn" and item.detail == "expires in 9 days"
    assert item.data["issuer"] == "CA"


def test_scheduler_ignores_cert_failures(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    cid = client.post("/api/canvases", json={"name": "Lab"}).json()["id"]
    nid = client.post(f"/api/canvases/{cid}/nodes", json={"type": "vm", "label": "web"}).json()[
        "id"
    ]
    client.post(f"/api/nodes/{nid}/checks", json={"kind": "http", "target": "https://w.test/"})

    async def fake_probe(_check) -> ProbeResult:
        return ProbeResult(
            CheckState.up, 5.0, "", cert={"expires_at": "garbage"}, cert_name="w:443"
        )

    monkeypatch.setattr(scheduler, "run_probe", fake_probe)
    with SessionLocal(bind=get_engine()) as s:
        check = s.scalars(select(Check)).one()
        res = asyncio.run(scheduler.run_check(s, check, NOW))
        assert res.state == CheckState.up
        assert check.last_state == CheckState.up
