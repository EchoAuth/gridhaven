"""Device media storage: type sniffing by magic bytes and files under the data dir."""

import uuid
from pathlib import Path

ALLOWED = {"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "application/pdf": "pdf"}


def sniff(data: bytes) -> str | None:
    """The mime type the bytes really are, or None when unrecognised."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data.startswith(b"%PDF-"):
        return "application/pdf"
    return None


def media_dir(data_dir: Path) -> Path:
    return data_dir / "media"


def _safe(name: str) -> bool:
    return bool(name) and "/" not in name and "\\" not in name and ".." not in name


def store(data_dir: Path, node_id: int, ext: str, data: bytes) -> str:
    folder = media_dir(data_dir)
    folder.mkdir(parents=True, exist_ok=True)
    name = f"n{node_id}-{uuid.uuid4().hex}.{ext}"
    (folder / name).write_bytes(data)
    return name


def read(data_dir: Path, name: str) -> bytes | None:
    if not _safe(name):
        return None
    path = media_dir(data_dir) / name
    return path.read_bytes() if path.is_file() else None


def remove(data_dir: Path, name: str | None) -> None:
    if name and _safe(name):
        (media_dir(data_dir) / name).unlink(missing_ok=True)
