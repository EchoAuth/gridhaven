"""Floor plan image handling: type checks, dimensions, SVG sanitising and file storage."""

import re
import struct
import uuid
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from pathlib import Path

PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
JPEG_MAGIC = b"\xff\xd8\xff"
SVG_NS = "http://www.w3.org/2000/svg"
XLINK_NS = "http://www.w3.org/1999/xlink"

EXTENSIONS = {"image/png": "png", "image/jpeg": "jpg", "image/svg+xml": "svg"}
ALLOWED_MIMES = tuple(EXTENSIONS)

_DROP_TAGS = {
    "script",
    "foreignobject",
    "iframe",
    "embed",
    "object",
    "animate",
    "set",
    "animatetransform",
    "animatemotion",
}
_SAFE_HREF = re.compile(r"^(#|data:image/(png|jpeg)[;,])", re.IGNORECASE)
_SOF = set(range(0xC0, 0xD0)) - {0xC4, 0xC8, 0xCC}


class ImageError(ValueError):
    """The upload is not an acceptable image (maps to 415)."""


@dataclass
class StoredImage:
    data: bytes
    mime: str
    width: int | None
    height: int | None


def png_size(data: bytes) -> tuple[int | None, int | None]:
    if len(data) < 24:
        return None, None
    width, height = struct.unpack(">II", data[16:24])
    return width or None, height or None


def jpeg_size(data: bytes) -> tuple[int | None, int | None]:
    i, n = 2, len(data)
    while i + 4 <= n:
        if data[i] != 0xFF:
            i += 1
            continue
        marker = data[i + 1]
        if marker == 0xFF:
            i += 1
            continue
        if marker in (0x01, 0xD8) or 0xD0 <= marker <= 0xD7:
            i += 2
            continue
        length = struct.unpack(">H", data[i + 2 : i + 4])[0]
        if marker in _SOF and i + 9 <= n:
            height, width = struct.unpack(">HH", data[i + 5 : i + 9])
            return width or None, height or None
        i += 2 + length
    return None, None


def _local(name: str) -> str:
    return name.rsplit("}", 1)[-1]


def _length(value: str | None) -> int | None:
    match = re.fullmatch(r"\s*(\d+(?:\.\d+)?)\s*(px)?\s*", value or "")
    if not match:
        return None
    number = round(float(match.group(1)))
    return number or None


def _svg_size(root: ET.Element) -> tuple[int | None, int | None]:
    width, height = _length(root.get("width")), _length(root.get("height"))
    if width and height:
        return width, height
    parts = re.split(r"[\s,]+", (root.get("viewBox") or "").strip())
    if len(parts) == 4:
        try:
            vb_w, vb_h = round(float(parts[2])), round(float(parts[3]))
        except ValueError:
            return width, height
        return width or vb_w or None, height or vb_h or None
    return width, height


def _clean(element: ET.Element) -> None:
    for child in list(element):
        if _local(child.tag).lower() in _DROP_TAGS:
            element.remove(child)
        else:
            _clean(child)
    for attr in list(element.attrib):
        local = _local(attr).lower()
        if local.startswith("on"):
            del element.attrib[attr]
        elif local == "href" and not _SAFE_HREF.match(element.attrib[attr].strip()):
            del element.attrib[attr]


def sanitize_svg(data: bytes) -> tuple[bytes, int | None, int | None]:
    probe = data.replace(b"\x00", b"").lower()
    if b"<!doctype" in probe or b"<!entity" in probe:
        raise ImageError("SVG must not contain a DOCTYPE or ENTITY declaration")
    try:
        root = ET.fromstring(data)
    except ET.ParseError as exc:
        raise ImageError("not a valid SVG document") from exc
    if root.tag not in (f"{{{SVG_NS}}}svg", "svg"):
        raise ImageError("root element is not svg")
    _clean(root)
    ET.register_namespace("", SVG_NS)
    ET.register_namespace("xlink", XLINK_NS)
    width, height = _svg_size(root)
    return ET.tostring(root, encoding="utf-8", xml_declaration=True), width, height


def process(data: bytes, mime: str) -> StoredImage:
    """Validate the bytes against the declared type; raises ImageError on a mismatch."""
    if mime == "image/png":
        if not data.startswith(PNG_MAGIC):
            raise ImageError("body is not a PNG image")
        return StoredImage(data, mime, *png_size(data))
    if mime == "image/jpeg":
        if not data.startswith(JPEG_MAGIC):
            raise ImageError("body is not a JPEG image")
        return StoredImage(data, mime, *jpeg_size(data))
    if mime == "image/svg+xml":
        clean, width, height = sanitize_svg(data)
        return StoredImage(clean, mime, width, height)
    raise ImageError(f"unsupported image type {mime}")


def plans_dir(data_dir: Path) -> Path:
    return data_dir / "floor-plans"


def store(data_dir: Path, plan_id: int, image: StoredImage) -> str:
    folder = plans_dir(data_dir)
    folder.mkdir(parents=True, exist_ok=True)
    name = f"{plan_id}-{uuid.uuid4().hex}.{EXTENSIONS[image.mime]}"
    (folder / name).write_bytes(image.data)
    return name


def remove(data_dir: Path, name: str | None) -> None:
    if name and Path(name).name == name:
        (plans_dir(data_dir) / name).unlink(missing_ok=True)


def read(data_dir: Path, name: str) -> bytes | None:
    if Path(name).name != name:
        return None
    path = plans_dir(data_dir) / name
    return path.read_bytes() if path.is_file() else None
