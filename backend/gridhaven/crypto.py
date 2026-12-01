"""Symmetric encryption for secrets stored in the database (SNMP communities and keys)."""

import base64

from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from gridhaven.config import get_settings


class CredentialError(Exception):
    """A stored secret cannot be decrypted, usually because the secret key changed."""


def _fernet() -> Fernet:
    raw = HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=b"gridhaven-snmp").derive(
        get_settings().secret_key.encode()
    )
    return Fernet(base64.urlsafe_b64encode(raw))


def encrypt(text: str) -> str:
    return _fernet().encrypt(text.encode()).decode()


def decrypt(token: str) -> str:
    try:
        return _fernet().decrypt(token.encode()).decode()
    except (InvalidToken, ValueError, UnicodeError) as exc:
        raise CredentialError("stored credentials cannot be decrypted") from exc
