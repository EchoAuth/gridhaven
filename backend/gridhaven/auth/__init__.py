"""Password hashing and stateless signed session tokens (stdlib HMAC)."""

import base64
import hashlib
import hmac
import secrets
import time

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

from gridhaven.config import Settings
from gridhaven.models import User

SESSION_COOKIE = "gh_session"

_hasher = PasswordHasher()


def hash_password(pw: str) -> str:
    return _hasher.hash(pw)


def verify_password(hash_: str, pw: str) -> bool:
    try:
        return _hasher.verify(hash_, pw)
    except (VerificationError, InvalidHashError):
        return False


def new_secret(prefix: str) -> str:
    return prefix + secrets.token_urlsafe(32)


def hash_secret(s: str) -> str:
    """SHA-256 hex digest; fine for high-entropy random secrets (no argon2 needed)."""
    return hashlib.sha256(s.encode()).hexdigest()


def _fingerprint(user: User) -> str:
    """Changes with the password and with each logout. Epoch 0 keeps the original value, so
    sessions issued before the epoch existed stay valid."""
    base = user.password_hash
    if user.session_epoch:
        base = f"{base}:{user.session_epoch}"
    return hashlib.sha256(base.encode()).hexdigest()[:16]


def _sign(payload: str, settings: Settings) -> str:
    return hmac.new(settings.secret_key.encode(), payload.encode(), hashlib.sha256).hexdigest()


def make_session(user: User, settings: Settings) -> str:
    payload = f"{user.id}.{int(time.time())}.{_fingerprint(user)}"
    body = base64.urlsafe_b64encode(payload.encode()).decode()
    return f"{body}.{_sign(payload, settings)}"


def read_session(value: str, settings: Settings, user: User | None = None) -> int | None:
    """Return the user id of a valid token, else None.

    With `user`, the password fingerprint must also match that user's current hash.
    """
    try:
        body, sig = value.rsplit(".", 1)
        payload = base64.urlsafe_b64decode(body.encode()).decode()
        user_id, issued, fp = payload.split(".")
        uid, issued_at = int(user_id), int(issued)
    except ValueError:
        return None
    if not hmac.compare_digest(sig, _sign(payload, settings)):
        return None
    if time.time() - issued_at > settings.session_days * 86400 or issued_at > time.time() + 60:
        return None
    if user is not None and (user.id != uid or not hmac.compare_digest(fp, _fingerprint(user))):
        return None
    return uid


def cookie_kwargs(settings: Settings) -> dict[str, object]:
    return {
        "key": SESSION_COOKIE,
        "max_age": settings.session_days * 86400,
        "httponly": True,
        "samesite": "lax",
        "path": "/",
        "secure": settings.cookie_secure,
    }
