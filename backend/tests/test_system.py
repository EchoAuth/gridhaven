import json
from collections.abc import Callable

import httpx
import pytest
from fastapi.testclient import TestClient

from gridhaven import tunnel
from gridhaven.config import get_settings

SECRET = "secret-tunnel-token-xyz"
METRICS = "http://cloudflared:2000"

Handler = Callable[[httpx.Request], httpx.Response]


@pytest.fixture
def fake_http(monkeypatch: pytest.MonkeyPatch) -> Callable[[Handler], list[str]]:
    real = httpx.AsyncClient

    def install(handler: Handler) -> list[str]:
        calls: list[str] = []

        def wrapped(request: httpx.Request) -> httpx.Response:
            calls.append(str(request.url))
            return handler(request)

        def factory(*args, **kwargs):
            kwargs["transport"] = httpx.MockTransport(wrapped)
            return real(*args, **kwargs)

        monkeypatch.setattr(tunnel.httpx, "AsyncClient", factory)
        return calls

    return install


def _configure(monkeypatch: pytest.MonkeyPatch, token: str = "", url: str = "") -> None:
    if token:
        monkeypatch.setenv("CF_TUNNEL_TOKEN", token)
    if url:
        monkeypatch.setenv("GRIDHAVEN_TUNNEL_METRICS_URL", url)
    get_settings.cache_clear()


def _tunnel(client: TestClient) -> dict:
    res = client.get("/api/system")
    assert res.status_code == 200
    return res.json()["tunnel"]


def test_not_configured_makes_no_call(client, fake_http):
    calls = fake_http(lambda r: httpx.Response(200))
    t = _tunnel(client)
    assert t["state"] == "not_configured" and t["configured"] is False
    assert calls == []


def test_unknown_without_metrics_url(client, monkeypatch, fake_http):
    _configure(monkeypatch, token=SECRET)
    calls = fake_http(lambda r: httpx.Response(200))
    t = _tunnel(client)
    assert t["state"] == "unknown" and t["configured"] is True
    assert "GRIDHAVEN_TUNNEL_METRICS_URL" in t["detail"]
    assert calls == []


def test_ready_connected(client, monkeypatch, fake_http):
    _configure(monkeypatch, url=METRICS + "/")
    calls = fake_http(lambda r: httpx.Response(200, json={"status": 200, "readyConnections": 4}))
    t = _tunnel(client)
    assert (t["state"], t["connections"]) == ("connected", 4)
    assert t["metrics_url"] == METRICS and t["detail"] is None
    assert calls == [f"{METRICS}/ready"]


def test_ready_503_disconnected(client, monkeypatch, fake_http):
    _configure(monkeypatch, url=METRICS)
    fake_http(lambda r: httpx.Response(503, json={"readyConnections": 0}))
    t = _tunnel(client)
    assert (t["state"], t["connections"]) == ("disconnected", 0)


def test_ready_zero_disconnected(client, monkeypatch, fake_http):
    _configure(monkeypatch, url=METRICS)
    fake_http(lambda r: httpx.Response(200, json={"readyConnections": 0}))
    assert _tunnel(client)["state"] == "disconnected"


def test_metrics_fallback(client, monkeypatch, fake_http):
    _configure(monkeypatch, url=METRICS)

    def handler(r: httpx.Request) -> httpx.Response:
        if r.url.path == "/ready":
            return httpx.Response(404)
        return httpx.Response(
            200,
            text="# HELP cloudflared_tunnel_ha_connections x\n"
            "# TYPE cloudflared_tunnel_ha_connections gauge\n"
            "cloudflared_tunnel_ha_connections 2\n",
        )

    fake_http(handler)
    t = _tunnel(client)
    assert (t["state"], t["connections"]) == ("connected", 2)


def test_connect_error_unreachable(client, monkeypatch, fake_http):
    _configure(monkeypatch, token=SECRET, url="http://user:pw@cloudflared:2000/x?token=" + SECRET)

    def boom(r: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused", request=r)

    fake_http(boom)
    res = client.get("/api/system")
    t = res.json()["tunnel"]
    assert t["state"] == "unreachable" and t["detail"] == "ConnectError"
    assert t["metrics_url"] == METRICS
    assert SECRET not in res.text and "pw" not in json.dumps(t)


def test_token_never_in_response(client, monkeypatch, fake_http):
    cases: list[Handler] = [
        lambda r: httpx.Response(200, json={"readyConnections": 1}),
        lambda r: httpx.Response(503),
        lambda r: httpx.Response(500),
    ]
    for handler in cases:
        _configure(monkeypatch, token=SECRET, url=METRICS)
        fake_http(handler)
        assert SECRET not in client.get("/api/system").text
    _configure(monkeypatch, token=SECRET)
    assert SECRET not in client.get("/api/system").text


def test_shape(client):
    body = client.get("/api/system").json()
    assert body["app_name"] == "Gridhaven" and body["database"] == "sqlite"
    assert body["checks_enabled"] is False and body["uptime_s"] >= 0
    assert body["started_at"] and body["python"] and body["version"]


def test_auth(client):
    key = client.post("/api/share").json()["key"]
    tok = client.post("/api/tokens", json={"name": "ci"}).json()["token"]
    assert client.get("/api/system").status_code == 200
    client.cookies.clear()
    assert client.get("/api/system").status_code == 401
    assert client.get("/api/system", headers={"X-Share-Key": key}).status_code == 403
    assert client.get("/api/system", headers={"Authorization": f"Bearer {tok}"}).status_code == 200


def test_openapi(client):
    op = client.get("/api/openapi.json").json()["paths"]["/api/system"]["get"]
    assert "system" in op["tags"]
