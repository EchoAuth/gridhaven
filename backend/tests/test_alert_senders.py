import json
import smtplib
from typing import Any

import httpx
import pytest

from gridhaven.alerts import senders
from gridhaven.alerts.senders import Outgoing, SendError

MSG = Outgoing("test", "TEST: hello\nsecond line", None, None, None, "test", "now")


class Seen(list):
    status = {"code": 200}


@pytest.fixture
def seen(monkeypatch: pytest.MonkeyPatch) -> Seen:
    calls = Seen()
    status = calls.status = {"code": 200}

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        return httpx.Response(status["code"])

    monkeypatch.setattr(senders, "HTTP_TRANSPORT", httpx.MockTransport(handler))
    return calls


async def test_discord(seen: Seen) -> None:
    await senders.send_discord({"username": "gh"}, {"url": "https://d.example/hook"}, MSG)
    req = seen[0]
    assert str(req.url) == "https://d.example/hook"
    assert json.loads(req.content) == {"content": MSG.text, "username": "gh"}
    await senders.send_discord({}, {"url": "https://d.example/hook"}, MSG)
    assert json.loads(seen[1].content) == {"content": MSG.text}


async def test_slack(seen: Seen) -> None:
    await senders.send_slack({}, {"url": "https://s.example/x"}, MSG)
    assert str(seen[0].url) == "https://s.example/x"
    assert json.loads(seen[0].content) == {"text": MSG.text}


async def test_telegram(seen: Seen) -> None:
    await senders.send_telegram({"chat_id": "42"}, {"token": "123:abc"}, MSG)
    assert str(seen[0].url) == "https://api.telegram.org/bot123:abc/sendMessage"
    assert json.loads(seen[0].content) == {"chat_id": "42", "text": MSG.text}


async def test_ntfy_with_and_without_token(seen: Seen) -> None:
    cfg = {"server": "https://ntfy.example/", "topic": "ops", "priority": 4}
    await senders.send_ntfy(cfg, {"token": "tk"}, MSG)
    req = seen[0]
    assert str(req.url) == "https://ntfy.example/ops"
    assert req.content.decode() == MSG.text
    assert req.headers["Title"] == "Gridhaven" and req.headers["Priority"] == "4"
    assert req.headers["Authorization"] == "Bearer tk"
    await senders.send_ntfy({"topic": "ops"}, {}, MSG)
    assert str(seen[1].url) == "https://ntfy.sh/ops"
    assert "Authorization" not in seen[1].headers


async def test_gotify(seen: Seen) -> None:
    await senders.send_gotify(
        {"server": "http://g.example:8080", "priority": 7}, {"token": "k"}, MSG
    )
    req = seen[0]
    assert str(req.url) == "http://g.example:8080/message"
    assert req.headers["X-Gotify-Key"] == "k"
    assert json.loads(req.content) == {"title": "Gridhaven", "message": MSG.text, "priority": 7}


async def test_http_error_status_and_no_secret_in_message(seen: Seen) -> None:
    seen.status["code"] = 502
    with pytest.raises(SendError) as exc:
        await senders.send_telegram({"chat_id": "1"}, {"token": "SECRETTOKEN"}, MSG)
    assert str(exc.value) == "telegram answered HTTP 502"


async def test_connect_error_hides_url(monkeypatch: pytest.MonkeyPatch) -> None:
    def boom(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("cannot reach " + str(request.url))

    monkeypatch.setattr(senders, "HTTP_TRANSPORT", httpx.MockTransport(boom))
    with pytest.raises(SendError) as exc:
        await senders.send_telegram({"chat_id": "1"}, {"token": "SECRETTOKEN"}, MSG)
    assert "SECRETTOKEN" not in str(exc.value)


class FakeSMTP:
    instances: list["FakeSMTP"] = []
    fail = False

    def __init__(self, host: str, port: int, timeout: float) -> None:
        self.args = (host, port, timeout)
        self.calls: list[tuple[str, Any]] = []
        type(self).instances.append(self)

    def __enter__(self) -> "FakeSMTP":
        return self

    def __exit__(self, *exc: object) -> None:
        return None

    def starttls(self) -> None:
        self.calls.append(("starttls", None))

    def login(self, user: str, password: str) -> None:
        self.calls.append(("login", (user, password)))

    def send_message(self, mail: Any) -> None:
        if FakeSMTP.fail:
            raise smtplib.SMTPAuthenticationError(535, b"no")
        self.calls.append(("send", mail))


class FakeSSL(FakeSMTP):
    instances: list["FakeSMTP"] = []


@pytest.fixture
def smtp(monkeypatch: pytest.MonkeyPatch) -> type[FakeSMTP]:
    FakeSMTP.instances = []
    FakeSMTP.fail = False
    FakeSSL.instances = []
    monkeypatch.setattr(senders, "SMTP_FACTORY", FakeSMTP)
    monkeypatch.setattr(senders, "SMTP_SSL_FACTORY", FakeSSL)
    return FakeSMTP


CFG = {
    "host": "mail.example",
    "port": 587,
    "from_addr": "gh@lab.example",
    "to_addrs": ["a@lab.example", "b@lab.example"],
}


async def test_smtp_starttls_login_send(smtp: type[FakeSMTP]) -> None:
    await senders.send_smtp({**CFG, "username": "gh", "tls": "starttls"}, {"password": "pw"}, MSG)
    inst = smtp.instances[0]
    assert inst.args == ("mail.example", 587, senders.TIMEOUT_S)
    assert [c[0] for c in inst.calls] == ["starttls", "login", "send"]
    assert inst.calls[1][1] == ("gh", "pw")
    mail = inst.calls[2][1]
    assert mail["Subject"] == "Gridhaven: TEST: hello"
    assert mail["To"] == "a@lab.example, b@lab.example"


async def test_smtp_ssl_and_no_password(smtp: type[FakeSMTP]) -> None:
    await senders.send_smtp({**CFG, "tls": "ssl"}, {}, MSG)
    assert not smtp.instances and [c[0] for c in FakeSSL.instances[0].calls] == ["send"]
    await senders.send_smtp({**CFG, "tls": "none"}, {}, MSG)
    assert [c[0] for c in smtp.instances[0].calls] == ["send"]


async def test_smtp_error_mapped(smtp: type[FakeSMTP]) -> None:
    smtp.fail = True
    with pytest.raises(SendError, match="smtp failed: SMTPAuthenticationError"):
        await senders.send_smtp(CFG, {"password": "pw"}, MSG)
