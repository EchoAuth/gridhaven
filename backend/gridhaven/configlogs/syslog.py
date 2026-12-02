import re
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

FACILITIES = (
    "kern",
    "user",
    "mail",
    "daemon",
    "auth",
    "syslog",
    "lpr",
    "news",
    "uucp",
    "cron",
    "authpriv",
    "ftp",
    "ntp",
    "audit",
    "alert",
    "clock",
    "local0",
    "local1",
    "local2",
    "local3",
    "local4",
    "local5",
    "local6",
    "local7",
)
MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")

PRI = re.compile(r"^<(\d{1,3})>")
V5424 = re.compile(r"^1 (\S+) (\S+) (\S+) (\S+) (\S+) (-|(?:\[[^\]]*\])+) ?(.*)$", re.S)
V3164 = re.compile(r"^([A-Z][a-z]{2}) +(\d{1,2}) (\d\d):(\d\d):(\d\d) (\S+) (.*)$", re.S)
TAG = re.compile(r"^([^\s:\[]{1,48})(?:\[[^\]]*\])?:\s?(.*)$", re.S)


@dataclass
class ParsedLine:
    message: str
    severity: int = 6
    facility: str = ""
    app: str = ""
    host: str = ""
    ts: datetime | None = None


def _nil(value: str) -> str:
    return "" if value == "-" else value


def _bsd_time(parts: tuple[str, ...], now: datetime) -> datetime | None:
    month, day, hh, mm, ss = parts
    try:
        stamp = (now.year, MONTHS.index(month) + 1, int(day), int(hh), int(mm), int(ss))
        ts = datetime(*stamp, tzinfo=UTC)
    except ValueError:
        return None
    # The year is not on the wire: a date well ahead of now belongs to last year.
    return ts.replace(year=ts.year - 1) if ts > now + timedelta(days=1) else ts


def parse_line(line: str, now: datetime) -> ParsedLine:
    """Parse one RFC 3164 or 5424 line; anything else is kept whole at severity 6."""
    raw = line.strip()
    pri = PRI.match(raw)
    if not pri or int(pri.group(1)) > 191:
        return ParsedLine(message=raw)
    value = int(pri.group(1))
    out = ParsedLine(message=raw, severity=value & 7, facility=FACILITIES[value >> 3])
    rest = raw[pri.end() :]
    m = V5424.match(rest)
    if m:
        stamp, host, app, _proc, _msgid, _sd, msg = m.groups()
        try:
            ts = datetime.fromisoformat(stamp) if stamp != "-" else None
        except ValueError:
            ts = None
        if ts is not None and ts.tzinfo is None:
            ts = ts.replace(tzinfo=UTC)
        out.ts = ts.astimezone(UTC) if ts else None
        out.host, out.app, out.message = _nil(host), _nil(app), msg.strip() or raw
        return out
    m = V3164.match(rest)
    if m:
        out.ts = _bsd_time(m.groups()[:5], now)
        out.host = m.group(6)
        body = m.group(7)
        tag = TAG.match(body)
        if tag:
            out.app, out.message = tag.group(1), tag.group(2).strip() or body
        else:
            out.message = body.strip() or body
        return out
    out.message = rest.strip() or raw
    return out
