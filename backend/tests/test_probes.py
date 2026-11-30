import asyncio
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from types import SimpleNamespace

import pytest

from gridhaven.checks import probes
from gridhaven.checks.probes import ProbeResult, probe_http, probe_icmp, probe_tcp, run_probe
from gridhaven.models import CheckState


def chk(**kw):
    base = dict(
        kind="tcp",
        target="127.0.0.1",
        port=None,
        expect_status=None,
        keyword=None,
        timeout_s=2,
    )
    return SimpleNamespace(**(base | kw))


class Handler(BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        if self.path == "/boom":
            self.send_response(503)
            self.end_headers()
            return
        body = b"hello gridhaven"
        self.send_response(200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_a) -> None:
        pass


@pytest.fixture
def http_url():
    server = HTTPServer(("127.0.0.1", 0), Handler)
    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()
    yield f"http://127.0.0.1:{server.server_port}"
    server.shutdown()
    server.server_close()


def free_port() -> int:
    import socket

    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


async def test_tcp_up_and_down() -> None:
    server = await asyncio.start_server(lambda r, w: w.close(), "127.0.0.1", 0)
    port = server.sockets[0].getsockname()[1]
    async with server:
        res = await probe_tcp(chk(port=port))
        assert res.state == CheckState.up and res.latency_ms is not None
    res = await probe_tcp(chk(port=free_port()))
    assert res.state == CheckState.down and res.detail == "connection refused"


async def test_http(http_url: str) -> None:
    assert (await probe_http(chk(target=http_url))).state == CheckState.up
    res = await probe_http(chk(target=http_url, expect_status=204))
    assert res.state == CheckState.down and res.detail == "HTTP 200"
    assert (await probe_http(chk(target=http_url, keyword="gridhaven"))).state == CheckState.up
    res = await probe_http(chk(target=http_url, keyword="nope"))
    assert res.state == CheckState.down and res.detail == "keyword not found"
    res = await probe_http(chk(target=http_url + "/boom"))
    assert res.state == CheckState.down and res.detail == "HTTP 503"
    res = await probe_http(chk(target=f"http://127.0.0.1:{free_port()}"))
    assert res.state == CheckState.down and res.detail == "ConnectError"


async def test_icmp_missing_binary(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(probes.shutil, "which", lambda _n: None)
    res = await probe_icmp(chk(target="10.0.0.1"))
    assert res.state == CheckState.unknown and res.detail == "ping not available"


class FakeProc:
    def __init__(self, code: int, out: bytes) -> None:
        self.returncode = code
        self._out = out

    async def communicate(self):
        return self._out, b""


async def test_icmp_mocked(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(probes.shutil, "which", lambda _n: "/bin/ping")
    calls = []

    async def fake_exec(*args, **_kw):
        calls.append(args)
        return FakeProc(0, b"64 bytes from x: icmp_seq=1 ttl=64 time=1.23 ms\n")

    monkeypatch.setattr(probes.asyncio, "create_subprocess_exec", fake_exec)
    res = await probe_icmp(chk(target="10.0.0.1"))
    assert res.state == CheckState.up and res.latency_ms == 1.23
    assert calls[0][:5] == ("ping", "-c", "1", "-W", "2")

    async def fail_exec(*_a, **_kw):
        return FakeProc(1, b"")

    monkeypatch.setattr(probes.asyncio, "create_subprocess_exec", fail_exec)
    assert (await probe_icmp(chk(target="10.0.0.1"))).state == CheckState.down
    assert (await probe_icmp(chk(target="-f"))).detail == "invalid target"


async def test_run_probe_never_raises() -> None:
    res = await run_probe(chk(kind="bogus"))
    assert res.state == CheckState.unknown
    res = await run_probe(chk(kind=probes.CheckKind.tcp, port="x"))
    assert res.state in {CheckState.unknown, CheckState.down}


def test_detail_truncated() -> None:
    assert len(ProbeResult(CheckState.down, None, "x" * 900).detail) == 500
