import pytest

from gridhaven.config import get_settings
from gridhaven.crypto import CredentialError, decrypt, encrypt


def test_round_trip() -> None:
    token = encrypt("public-community")
    assert "public-community" not in token
    assert decrypt(token) == "public-community"
    assert encrypt("x") != encrypt("x")  # fresh IV each time


def test_bad_token() -> None:
    with pytest.raises(CredentialError):
        decrypt("not-a-token")


def test_changed_secret_key(monkeypatch: pytest.MonkeyPatch) -> None:
    token = encrypt("abc")
    monkeypatch.setenv("GRIDHAVEN_SECRET_KEY", "another")
    get_settings.cache_clear()
    with pytest.raises(CredentialError):
        decrypt(token)
