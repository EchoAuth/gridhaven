import asyncio
import re
import shutil
import time
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlsplit

import httpx

from gridhaven.checks.certs import fetch_cert_info
from gridhaven.models import Check, CheckKind, CheckState

MAX_BODY = 1024 * 1024
MAX_DETAIL = 500
CERT_EVERY_S = 6 * 3600
_cert_last: dict[Any, float] = {}
_clock = time.monotonic
_TIME_RE = re.compile(r"time[=<]\s*([0-9.]+)")


@dataclass(slots=True)
class ProbeResult:
    state: CheckState
    latency_ms: float | None = None
    detail: str = ""
    cert: dict[str, Any] | None = None  # set by https http checks: expires_at, issuer, subject
    cert_name: str = ""

    def __post_init__(self) -> None:
        self.detail = self.detail[:MAX_DETAIL]


def _elapsed_ms(start: float) -> float:
    return round((time.perf_counter() - start) * 1000, 2)


async def probe_icmp(check: Check) -> ProbeResult:
    if shutil.which("ping") is None:
        return ProbeResult(CheckState.unknown, None, "ping not available")
    target = check.target
    if target.startswith("-"):
        return ProbeResult(CheckState.down, None, "invalid target")
    proc = await asyncio.create_subprocess_exec(
        "ping",
        "-c",
        "1",
        "-W",
        str(check.timeout_s),
        target,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.STDOUT,
    )
    try:
        out, _ = await asyncio.wait_for(proc.communicate(), check.timeout_s + 2)
    except TimeoutError:
        proc.kill()
        await proc.wait()
        return ProbeResult(CheckState.down, None, "timeout")
    text = out.decode(errors="replace") if out else ""
    if proc.returncode == 0:
        match = _TIME_RE.search(text)
        return ProbeResult(CheckState.up, float(match.group(1)) if match else None, "")
    return ProbeResult(CheckState.down, None, "no reply")


async def probe_tcp(check: Check) -> ProbeResult:
    start = time.perf_counter()
    try:
        _, writer = await asyncio.wait_for(
            asyncio.open_connection(check.target, check.port), check.timeout_s
        )
    except TimeoutError:
        return ProbeResult(CheckState.down, None, "timeout")
    except ConnectionRefusedError:
        return ProbeResult(CheckState.down, None, "connection refused")
    except OSError as exc:
        return ProbeResult(CheckState.down, None, str(exc) or type(exc).__name__)
    latency = _elapsed_ms(start)
    writer.close()
    try:
        await writer.wait_closed()
    except OSError:
        pass
    return ProbeResult(CheckState.up, latency, "")


async def _capture_cert(check: Check, result: ProbeResult) -> None:
    """Attach the TLS certificate to an https result, at most once per 6 h per check."""
    try:
        parts = urlsplit(check.target)
        if parts.scheme != "https" or not parts.hostname:
            return
        key = getattr(check, "id", None) or check.target
        now = _clock()
        last = _cert_last.get(key)
        if last is not None and now - last < CERT_EVERY_S:
            return
        _cert_last[key] = now
        port = parts.port or 443
        info = await asyncio.to_thread(fetch_cert_info, parts.hostname, port, check.timeout_s)
        if info:
            result.cert = info
            result.cert_name = f"{parts.hostname}:{port}"
    except Exception:
        return


async def probe_http(check: Check) -> ProbeResult:
    result = await _probe_http(check)
    await _capture_cert(check, result)
    return result


async def _probe_http(check: Check) -> ProbeResult:
    start = time.perf_counter()
    try:
        async with httpx.AsyncClient(
            timeout=check.timeout_s, follow_redirects=True, verify=False
        ) as client:
            async with client.stream("GET", check.target) as response:
                status = response.status_code
                ok = status == check.expect_status if check.expect_status else 200 <= status < 400
                if not ok:
                    return ProbeResult(CheckState.down, _elapsed_ms(start), f"HTTP {status}")
                if check.keyword:
                    body = bytearray()
                    async for chunk in response.aiter_bytes():
                        body += chunk
                        if len(body) >= MAX_BODY:
                            break
                    text = bytes(body[:MAX_BODY]).decode(response.encoding or "utf-8", "replace")
                    if check.keyword not in text:
                        return ProbeResult(CheckState.down, _elapsed_ms(start), "keyword not found")
                return ProbeResult(CheckState.up, _elapsed_ms(start), f"HTTP {status}")
    except Exception as exc:
        return ProbeResult(CheckState.down, None, type(exc).__name__)


async def run_probe(check: Check) -> ProbeResult:
    try:
        match check.kind:
            case CheckKind.icmp:
                return await probe_icmp(check)
            case CheckKind.tcp:
                return await probe_tcp(check)
            case CheckKind.http:
                return await probe_http(check)
        return ProbeResult(CheckState.unknown, None, f"unsupported kind {check.kind}")
    except Exception as exc:
        return ProbeResult(CheckState.unknown, None, f"{type(exc).__name__}: {exc}")
