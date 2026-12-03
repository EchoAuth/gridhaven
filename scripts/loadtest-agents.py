#!/usr/bin/env python3
"""Load test for the agent report endpoint: N simulated agents, p95 latency and error rate.

Usage: python scripts/loadtest-agents.py --password SECRET [--agents 100 --reports 10]
Prints one JSON line and exits 1 when p95 or the error rate is over its limit.
Needs Python 3.11+, httpx and an admin account on the target station.
"""

import argparse
import asyncio
import json
import math
import os
import random
import sys
import time
from datetime import UTC, datetime
from typing import Any

import httpx

MAX_RETRY_WAIT_S = 2.0


def _report_body(uid: str, rng: random.Random) -> dict[str, Any]:
    return {
        "agent_uid": uid,
        "sent_at": datetime.now(UTC).isoformat(),
        "version": "loadtest",
        "uptime_s": rng.randint(1000, 100000),
        "cpu_pct": round(rng.uniform(0, 100), 1),
        "load1": round(rng.uniform(0, 4), 2),
        "mem_pct": round(rng.uniform(10, 90), 1),
        "swap_pct": 0.0,
        "disks": [{"mount": "/", "used_bytes": 40_000_000_000, "total_bytes": 100_000_000_000}],
        "net_rx_bps": round(rng.uniform(0, 1e6), 1),
        "net_tx_bps": round(rng.uniform(0, 1e6), 1),
    }


def _percentile(values: list[float], pct: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, max(0, math.ceil(pct / 100 * len(ordered)) - 1))]


async def _setup(
    client: httpx.AsyncClient, username: str, password: str, agents: int
) -> list[tuple[str, str]]:
    status = (await client.get("/api/auth/status")).json()
    if status.get("setup_required"):
        res = await client.post(
            "/api/auth/setup", json={"username": username, "password": password}
        )
        res.raise_for_status()
    res = await client.post("/api/auth/login", json={"username": username, "password": password})
    res.raise_for_status()
    canvases = (await client.get("/api/canvases")).json()
    if not canvases:
        (await client.post("/api/canvases", json={"name": "Load test"})).raise_for_status()
    out: list[tuple[str, str]] = []
    for i in range(agents):
        res = await client.post("/api/agent-tokens", json={"name": f"load-{i}"})
        res.raise_for_status()
        token = res.json()["token"]
        uid = f"load-{i:04d}-0000"
        res = await client.post(
            "/api/agent/enroll",
            headers={"Authorization": f"Bearer {token}"},
            json={
                "agent_uid": uid,
                "name": f"load-{i}",
                "hostname": f"load-{i}",
                "os": "Loadtest",
                "kernel": "0",
                "version": "loadtest",
                "interval_s": 30,
            },
        )
        res.raise_for_status()
        out.append((token, uid))
    return out


async def run(
    base_url: str,
    password: str,
    agents: int = 100,
    reports: int = 10,
    interval: float = 1.0,
    username: str = "admin",
    transport: httpx.AsyncBaseTransport | None = None,
) -> dict[str, Any]:
    """Enrol `agents` agents and send `reports` reports each; return the summary dict."""
    latencies: list[float] = []
    counts = {"ok": 0, "throttled": 0, "errors": 0}
    limits = httpx.Limits(max_connections=agents + 10)
    async with httpx.AsyncClient(
        base_url=base_url, transport=transport, timeout=30, limits=limits
    ) as admin:
        creds = await _setup(admin, username, password, agents)

    async def agent(client: httpx.AsyncClient, token: str, uid: str, seed: int) -> None:
        rng = random.Random(seed)
        headers = {"Authorization": f"Bearer {token}"}
        for n in range(reports):
            started = time.perf_counter()
            try:
                res = await client.post(
                    "/api/agent/report", json=_report_body(uid, rng), headers=headers
                )
                latencies.append((time.perf_counter() - started) * 1000)
                if res.status_code == 429:
                    counts["throttled"] += 1
                    try:
                        wait = float(res.headers.get("Retry-After", "1"))
                    except ValueError:
                        wait = 1.0
                    await asyncio.sleep(min(wait, MAX_RETRY_WAIT_S))
                    continue
                if res.is_success:
                    counts["ok"] += 1
                else:
                    counts["errors"] += 1
            except Exception:
                latencies.append((time.perf_counter() - started) * 1000)
                counts["errors"] += 1
            if n < reports - 1:
                await asyncio.sleep(interval + (rng.uniform(0, 0.2) if interval > 0 else 0))

    async with httpx.AsyncClient(
        base_url=base_url, transport=transport, timeout=30, limits=limits
    ) as client:
        await asyncio.gather(*(agent(client, t, u, i) for i, (t, u) in enumerate(creds)))

    requests = counts["ok"] + counts["throttled"] + counts["errors"]
    return {
        "agents": agents,
        "requests": requests,
        **counts,
        "error_rate": round(counts["errors"] / requests, 4) if requests else 0.0,
        "p50_ms": round(_percentile(latencies, 50), 1),
        "p95_ms": round(_percentile(latencies, 95), 1),
        "max_ms": round(max(latencies, default=0.0), 1),
    }


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description="Load test the agent report endpoint.")
    p.add_argument("--url", default="http://127.0.0.1:8080")
    p.add_argument("--username", default="admin")
    p.add_argument("--password", default=os.environ.get("GRIDHAVEN_LOADTEST_PASSWORD"))
    p.add_argument("--agents", type=int, default=100)
    p.add_argument("--reports", type=int, default=10, help="reports per agent")
    p.add_argument("--interval", type=float, default=1.0, help="seconds between reports")
    p.add_argument("--p95-ms", type=float, default=500, help="fail above this p95 latency")
    p.add_argument("--max-error-rate", type=float, default=0.01)
    args = p.parse_args(argv)
    if not args.password:
        p.error("--password or GRIDHAVEN_LOADTEST_PASSWORD is required")
    result = asyncio.run(
        run(args.url, args.password, args.agents, args.reports, args.interval, args.username)
    )
    print(json.dumps(result))
    failed = result["p95_ms"] > args.p95_ms or result["error_rate"] > args.max_error_rate
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
