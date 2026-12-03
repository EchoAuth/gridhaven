"""The newest agent release the server knows about, and the version comparison behind "Outdated"."""

import json
import re
import threading
from dataclasses import dataclass
from pathlib import Path

from gridhaven.config import get_settings

_VERSION = re.compile(r"^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$")
_lock = threading.Lock()
_cache: dict[Path, tuple[int, "AgentRelease | None"]] = {}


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
