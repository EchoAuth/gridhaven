"""Pure parsing and per-row validation of import files. No database access."""

import csv
import io
import ipaddress
import json
import re
from dataclasses import dataclass, field
from typing import Any

from gridhaven.models import LinkKind, NodeType

MAX_BYTES = 1_000_000
MAX_ROWS = 2000
NODE_FIELDS = ("label", "type", "hostname", "ip", "mac", "zone", "parent", "notes")
LINK_FIELDS = ("source", "target", "kind", "label")
MAC_RE = re.compile(r"^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$")


class ParseError(ValueError):
    """The content cannot be read as an import file (HTTP 422)."""


class ImportTooLargeError(ParseError):
    """The content exceeds the size or row limit (HTTP 413)."""


@dataclass
class ParsedRow:
    row: int
    label: str = ""
    type: str = ""
    hostname: str = ""
    ip: str = ""
    mac: str = ""
    zone: str = ""
    parent: str = ""
    notes: str = ""
    errors: list[str] = field(default_factory=list)


@dataclass
class ParsedLink:
    source: str = ""
    target: str = ""
    kind: str = ""
    label: str = ""
    errors: list[str] = field(default_factory=list)


@dataclass
class ParsedImport:
    format: str
    rows: list[ParsedRow] = field(default_factory=list)
    links: list[ParsedLink] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)


def _check_size(text: str) -> None:
    if len(text.encode("utf-8")) > MAX_BYTES:
        raise ImportTooLargeError("content is larger than 1 MB")


def _check_rows(count: int) -> None:
    if count > MAX_ROWS:
        raise ImportTooLargeError(f"more than {MAX_ROWS} rows")


def _validate_row(row: ParsedRow) -> None:
    if not 1 <= len(row.label) <= 120:
        row.errors.append("label: must be 1 to 120 characters")
    if row.type and row.type not in {t.value for t in NodeType}:
        row.errors.append(
            f"type: '{row.type}' is not one of {', '.join(t.value for t in NodeType)}"
        )
    if row.ip:
        try:
            row.ip = str(ipaddress.ip_address(row.ip))
        except ValueError:
            row.errors.append("ip: not a valid address")
    if row.mac:
        if MAC_RE.match(row.mac):
            row.mac = row.mac.lower().replace("-", ":")
        else:
            row.errors.append("mac: not a valid MAC address")
    if len(row.hostname) > 255:
        row.errors.append("hostname: longer than 255 characters")


def _validate_link(link: ParsedLink) -> None:
    if not link.source:
        link.errors.append("source: required")
    if not link.target:
        link.errors.append("target: required")
    if link.kind and link.kind not in {k.value for k in LinkKind}:
        link.errors.append(
            f"kind: '{link.kind}' is not one of {', '.join(k.value for k in LinkKind)}"
        )
    if len(link.label) > 120:
        link.errors.append("label: longer than 120 characters")


def _sniff(text: str) -> str:
    sample = text[:4096]
    try:
        return csv.Sniffer().sniff(sample, delimiters=",;").delimiter
    except csv.Error:
        first = sample.splitlines()[0] if sample.strip() else ""
        return ";" if first.count(";") > first.count(",") else ","


def parse_csv(text: str) -> ParsedImport:
    _check_size(text)
    text = text.lstrip("﻿")
    if not text.strip():
        raise ParseError("CSV is empty: a header row with a label column is required")
    reader = csv.reader(io.StringIO(text, newline=""), delimiter=_sniff(text))
    records = iter(reader)
    header = next((r for r in records if any(c.strip() for c in r)), None)
    if header is None:
        raise ParseError("CSV has no header row")
    names = [c.strip().lower() for c in header]
    if "label" not in names:
        raise ParseError("CSV header needs a 'label' column")
    out = ParsedImport(format="csv")
    index: dict[str, int] = {}
    for i, name in enumerate(names):
        if name in NODE_FIELDS:
            index.setdefault(name, i)
        elif name:
            warning = f"unknown column: {name}"
            if warning not in out.warnings:
                out.warnings.append(warning)
    for number, record in enumerate(records, start=2):
        if not any(c.strip() for c in record):
            continue
        _check_rows(len(out.rows) + 1)
        values = {f: (record[i].strip() if i < len(record) else "") for f, i in index.items()}
        row = ParsedRow(row=number, **values)
        row.type = row.type.lower()
        _validate_row(row)
        out.rows.append(row)
    return out


def _strings(item: Any, fields: tuple[str, ...], errors: list[str]) -> dict[str, str]:
    values: dict[str, str] = {}
    for f in fields:
        v = item.get(f)
        if v is None:
            values[f] = ""
        elif isinstance(v, str):
            values[f] = v.strip()
        elif isinstance(v, (int, float)) and not isinstance(v, bool):
            values[f] = str(v)
        else:
            values[f] = ""
            errors.append(f"{f}: must be a string")
    return values


def parse_json(text: str) -> ParsedImport:
    _check_size(text)
    try:
        data = json.loads(text.lstrip("﻿"))
    except json.JSONDecodeError as exc:
        raise ParseError(
            f"malformed JSON: {exc.msg} (line {exc.lineno}, column {exc.colno})"
        ) from exc
    if isinstance(data, list):
        data = {"nodes": data}
    if not isinstance(data, dict):
        raise ParseError("JSON must be an object with 'nodes' (and optional 'links') or an array")
    nodes, links = data.get("nodes", []), data.get("links", [])
    if not isinstance(nodes, list) or not isinstance(links, list):
        raise ParseError("'nodes' and 'links' must be arrays")
    _check_rows(len(nodes))
    _check_rows(len(links))
    out = ParsedImport(format="json")
    for key in data:
        if key not in ("nodes", "links"):
            out.warnings.append(f"unknown key: {key}")
    unknown: set[str] = set()
    for number, item in enumerate(nodes, start=1):
        if not isinstance(item, dict):
            out.rows.append(ParsedRow(row=number, errors=["row: must be an object"]))
            continue
        unknown.update(k for k in item if k not in NODE_FIELDS)
        errors: list[str] = []
        row = ParsedRow(row=number, **_strings(item, NODE_FIELDS, errors))
        row.type = row.type.lower()
        row.errors.extend(errors)
        _validate_row(row)
        out.rows.append(row)
    out.warnings.extend(f"unknown field: {k}" for k in sorted(unknown))
    for item in links:
        link = ParsedLink()
        if not isinstance(item, dict):
            link.errors.append("link: must be an object")
        else:
            errors = []
            link = ParsedLink(**_strings(item, LINK_FIELDS, errors))
            link.kind = link.kind.lower()
            link.errors.extend(errors)
            _validate_link(link)
        out.links.append(link)
    return out
