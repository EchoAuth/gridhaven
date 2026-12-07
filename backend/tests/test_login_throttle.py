import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from gridhaven.auth.throttle import LoginThrottle
from gridhaven.config import Settings, get_settings

CREDS = {"username": "admin", "password": "correct-horse-battery"}
WRONG = {"username": "admin", "password": "wrong-wrong-wrong"}


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def test_throttle_blocks_after_limit_and_expires() -> None:
    clock = Clock()
    t = LoginThrottle(clock)
    for _ in range(3):
        assert t.retry_after("k", 3, 60) == 0
        t.record_failure("k", 60)
    assert t.retry_after("k", 3, 60) == 60
    clock.now += 59
    assert t.retry_after("k", 3, 60) == 1
    clock.now += 2
    assert t.retry_after("k", 3, 60) == 0


def test_throttle_reset_and_disabled() -> None:
    t = LoginThrottle(Clock())
    for _ in range(5):
        t.record_failure("k", 60)
    assert t.retry_after("k", 5, 60) > 0
    assert t.retry_after("k", 0, 60) == 0
    t.reset("k")
    assert t.retry_after("k", 5, 60) == 0


def test_throttle_keys_are_independent() -> None:
    t = LoginThrottle(Clock())
    for _ in range(2):
        t.record_failure("a", 60)
    assert t.retry_after("a", 2, 60) > 0
    assert t.retry_after("b", 2, 60) == 0


def test_login_is_rate_limited(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GRIDHAVEN_LOGIN_MAX_FAILURES", "3")
    get_settings.cache_clear()
    for _ in range(3):
        assert client.post("/api/auth/login", json=WRONG).status_code == 401
    blocked = client.post("/api/auth/login", json=WRONG)
    assert blocked.status_code == 429
    assert int(blocked.headers["Retry-After"]) > 0
    # The right password does not help while blocked.
    assert client.post("/api/auth/login", json=CREDS).status_code == 429


def test_successful_login_resets_counter(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("GRIDHAVEN_LOGIN_MAX_FAILURES", "3")
    get_settings.cache_clear()
    for _ in range(2):
        assert client.post("/api/auth/login", json=WRONG).status_code == 401
    assert client.post("/api/auth/login", json=CREDS).status_code == 200
    for _ in range(2):
        assert client.post("/api/auth/login", json=WRONG).status_code == 401


def test_login_limit_can_be_disabled(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GRIDHAVEN_LOGIN_MAX_FAILURES", "0")
    get_settings.cache_clear()
    for _ in range(12):
        assert client.post("/api/auth/login", json=WRONG).status_code == 401


def test_setup_token_required(anon_client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GRIDHAVEN_SETUP_TOKEN", "s3cret-token")
    get_settings.cache_clear()
    assert anon_client.get("/api/auth/status").json()["setup_token_required"] is True
    assert anon_client.post("/api/auth/setup", json=CREDS).status_code == 403
    wrong = {**CREDS, "setup_token": "nope"}
    assert anon_client.post("/api/auth/setup", json=wrong).status_code == 403
    ok = {**CREDS, "setup_token": "s3cret-token"}
    assert anon_client.post("/api/auth/setup", json=ok).status_code == 201
    assert anon_client.get("/api/auth/status").json()["setup_token_required"] is False


def test_setup_token_attempts_are_limited(
    anon_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("GRIDHAVEN_SETUP_TOKEN", "s3cret-token")
    monkeypatch.setenv("GRIDHAVEN_LOGIN_MAX_FAILURES", "2")
    get_settings.cache_clear()
    for _ in range(2):
        assert anon_client.post("/api/auth/setup", json=CREDS).status_code == 403
    ok = {**CREDS, "setup_token": "s3cret-token"}
    assert anon_client.post("/api/auth/setup", json=ok).status_code == 429


def test_setup_without_token_setting_is_open(anon_client: TestClient) -> None:
    assert anon_client.get("/api/auth/status").json()["setup_token_required"] is False
    assert anon_client.post("/api/auth/setup", json=CREDS).status_code == 201


@pytest.mark.parametrize("value", ["change-me", "CHANGE-ME", " changeme "])
def test_placeholder_secret_key_is_rejected(value: str) -> None:
    with pytest.raises(ValidationError, match="placeholder"):
        Settings(secret_key=value)


def test_real_secret_key_is_accepted() -> None:
    assert Settings(secret_key="a" * 64).secret_key == "a" * 64


def test_security_headers_on_every_response(anon_client: TestClient) -> None:
    for path in ("/api/health", "/api/canvases", "/nope"):
        headers = anon_client.get(path).headers
        assert headers["x-content-type-options"] == "nosniff"
        assert headers["x-frame-options"] == "SAMEORIGIN"
        assert headers["referrer-policy"] == "same-origin"
