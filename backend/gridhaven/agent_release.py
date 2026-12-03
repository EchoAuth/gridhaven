"""The newest agent release the server knows about, and the version comparison behind "Outdated"."""

import hashlib
import json
import re
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from sqlalchemy.orm import Session

from gridhaven.config import get_settings
from gridhaven.models import Setting

_VERSION = re.compile(r"^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$")
_lock = threading.Lock()
_cache: dict[Path, tuple[int, "AgentRelease | None"]] = {}


ROLLOUT_KEY = "agent.rollout_pct"
BUNDLE_NAME = "gridhaven-agent.mjs"
BUNDLE_URL = f"/agent/{BUNDLE_NAME}"
_SHA256 = re.compile(r"^[0-9a-f]{64}$")


@dataclass(frozen=True)
class UpdateOffer:
    version: str
    url: str
    sha256: str


@dataclass(frozen=True)
class AgentRelease:
    version: str
    sha256: str | None = None


def _parse(value: str | None) -> tuple[int, int, int] | None:
    match = _VERSION.match((value or "").strip())
    return (int(match[1]), int(match[2]), int(match[3])) if match else None


def is_outdated(version: str, latest: str | None) -> bool:
    """True when `version` is numerically older than `latest`; False if either is unusable."""
    mine, newest = _parse(version), _parse(latest)
    return mine is not None and newest is not None and mine < newest


def _read_file(path: Path) -> AgentRelease | None:
    try:
        mtime = path.stat().st_mtime_ns
    except OSError:
        return None
    with _lock:
        hit = _cache.get(path)
        if hit is not None and hit[0] == mtime:
            return hit[1]
    release: AgentRelease | None = None
    try:
        data = json.loads(path.read_text())
        version = str(data.get("version") or "").strip()
        sha = data.get("sha256")
        if version:
            release = AgentRelease(version, sha if isinstance(sha, str) and sha else None)
    except (OSError, ValueError, AttributeError):
        release = None
    with _lock:
        _cache[path] = (mtime, release)
    return release


def latest_release() -> AgentRelease | None:
    settings = get_settings()
    dist = settings.agent_dist_dir
    from_file = _read_file(dist / "version.json") if dist else None
    pinned = (settings.agent_latest_version or "").strip()
    if pinned:
        sha = from_file.sha256 if from_file and from_file.version == pinned else None
        return AgentRelease(pinned, sha)
    return from_file


def latest_version() -> str | None:
    release = latest_release()
    return release.version if release else None


def rollout_bucket(agent_uid: str) -> int:
    """A fixed bucket 0..99 for an agent, so a wider percentage keeps every earlier agent."""
    return int(hashlib.sha256(agent_uid.encode()).hexdigest()[:8], 16) % 100


def rollout_pct(session: Session) -> tuple[int, Literal["setting", "env"]]:
    """The staged rollout percentage: the stored setting if valid, else the environment default."""
    row = session.get(Setting, ROLLOUT_KEY)
    value = row.value_json if row is not None else None
    if isinstance(value, int) and not isinstance(value, bool) and 0 <= value <= 100:
        return value, "setting"
    return get_settings().agent_rollout_pct, "env"


def update_offer(version: str, self_update: bool, agent_uid: str, pct: int) -> UpdateOffer | None:
    """An offer to replace the bundle, only for an opted-in, outdated agent in the rollout."""
    if not self_update or rollout_bucket(agent_uid) >= pct:
        return None
    release = latest_release()
    if release is None or not is_outdated(version, release.version):
        return None
    if release.sha256 is None or not _SHA256.match(release.sha256):
        return None
    dist = get_settings().agent_dist_dir
    if not dist or not (dist / BUNDLE_NAME).is_file():
        return None
    return UpdateOffer(release.version, BUNDLE_URL, release.sha256)
