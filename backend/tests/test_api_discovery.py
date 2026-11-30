import asyncio
import time

import pytest
from fastapi.testclient import TestClient

from gridhaven.discovery import scanner
from gridhaven.discovery.scanner import HostHit


@pytest.fixture(autouse=True)
def _python_scanner(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GRIDHAVEN_SCAN_PREFER_NMAP", "false")
    hits = [
        HostHit(ip="10.0.0.1", hostname="router.lan", open_ports=[53, 80]),
        HostHit(ip="10.0.0.2", open_ports=[445]),
        HostHit(ip="10.0.0.3", open_ports=[22]),
    ]

    async def fake(_hosts, _ports, on_progress=None, **_kw):
        if on_progress:
            on_progress(1.0)
        return hits

    monkeypatch.setattr(scanner, "scan_python", fake)


def scan(client: TestClient, cidr: str = "10.0.0.0/29", **kw) -> dict:
    res = client.post("/api/discovery/scans", json={"cidr": cidr, **kw})
    assert res.status_code == 202, res.text
    job = res.json()
    for _ in range(100):
        job = client.get(f"/api/discovery/scans/{job['id']}").json()
        if job["status"] not in ("queued", "running"):
            return job
        time.sleep(0.05)
    raise AssertionError(job)


def canvas(client: TestClient) -> int:
    return client.post("/api/canvases", json={"name": "Lab"}).json()["id"]


def pending(client: TestClient) -> list[dict]:
    return client.get("/api/discovery/hosts", params={"status": "pending"}).json()


def test_scan_fills_queue_without_duplicates(client: TestClient) -> None:
    job = scan(client)
    assert job["status"] == "done" and job["hosts_found"] == 3 and job["progress"] == 1.0
    assert job["method"] == "python" and job["started_at"] and job["finished_at"]
    assert [h["ip"] for h in pending(client)] == ["10.0.0.1", "10.0.0.2", "10.0.0.3"]
    job2 = scan(client)
    assert len(pending(client)) == 3
    assert {h["job_id"] for h in pending(client)} == {job2["id"]}
    assert [j["id"] for j in client.get("/api/discovery/scans").json()] == [job2["id"], job["id"]]
    hosts = client.get("/api/discovery/hosts", params={"job_id": job2["id"]}).json()
    assert [h["suggested_type"] for h in hosts] == ["router", "nas", "server"]


def test_accept_creates_node(client: TestClient) -> None:
    scan(client)
    cid = canvas(client)
    host = pending(client)[0]
    res = client.post(f"/api/discovery/hosts/{host['id']}/accept", json={"canvas_id": cid})
    assert res.status_code == 201, res.text
    node = res.json()
    assert (node["label"], node["ip"], node["hostname"], node["type"]) == (
        "router.lan",
        "10.0.0.1",
        "router.lan",
        "router",
    )
    assert node["canvas_id"] == cid
    assert node["meta"]["discovery"] == {"open_ports": [53, 80], "vendor": "", "source": "scan"}
    assert client.get(f"/api/canvases/{cid}/nodes").json()[0]["id"] == node["id"]
    done = client.get("/api/discovery/hosts", params={"status": "accepted"}).json()
    assert done[0]["node_id"] == node["id"]
    again = client.post(f"/api/discovery/hosts/{host['id']}/accept", json={"canvas_id": cid})
    assert again.status_code == 409


def test_accept_overrides_and_errors(client: TestClient) -> None:
    scan(client)
    cid = canvas(client)
    other = client.post("/api/canvases", json={"name": "Other"}).json()["id"]
    zone = client.post(f"/api/canvases/{other}/zones", json={"name": "z"}).json()["id"]
    h2 = pending(client)[1]["id"]
    url = f"/api/discovery/hosts/{h2}/accept"
    assert client.post(url, json={"canvas_id": 999}).status_code == 404
    assert client.post(url, json={"canvas_id": cid, "zone_id": zone}).status_code == 422
    res = client.post(
        url,
        json={"canvas_id": other, "zone_id": zone, "type": "vm", "label": "Box", "x": 5, "y": 6},
    )
    node = res.json()
    assert (node["label"], node["type"], node["zone_id"], node["x"], node["y"]) == (
        "Box",
        "vm",
        zone,
        5,
        6,
    )
    ip_only = pending(client)[-1]
    assert ip_only["hostname"] == ""
    res = client.post(f"/api/discovery/hosts/{ip_only['id']}/accept", json={"canvas_id": cid})
    assert res.json()["label"] == "10.0.0.3"


def test_ignore_and_delete(client: TestClient) -> None:
    scan(client)
    hid = pending(client)[0]["id"]
    assert client.post(f"/api/discovery/hosts/{hid}/ignore").json()["status"] == "ignored"
    assert client.post(f"/api/discovery/hosts/{hid}/ignore").status_code == 409
    assert len(pending(client)) == 2
    assert client.delete(f"/api/discovery/hosts/{hid}").status_code == 204
    assert client.delete(f"/api/discovery/hosts/{hid}").status_code == 404


def test_bulk(client: TestClient) -> None:
    scan(client)
    cid = canvas(client)
    ids = [h["id"] for h in pending(client)]
    res = client.post(
        "/api/discovery/hosts/bulk", json={"ids": [ids[0], ids[0], 9999], "action": "ignore"}
    )
    assert res.json() == {"accepted": [], "ignored": 1, "skipped": 1}
    res = client.post("/api/discovery/hosts/bulk", json={"ids": ids, "action": "accept"})
    assert res.status_code == 422
    res = client.post(
        "/api/discovery/hosts/bulk", json={"ids": ids, "action": "accept", "canvas_id": cid}
    )
    body = res.json()
    assert len(body["accepted"]) == 2 and body["skipped"] == 1 and body["ignored"] == 0
    nodes = client.get(f"/api/canvases/{cid}/nodes").json()
    assert [(n["x"], n["y"]) for n in nodes] == [(0, 0), (220, 0)]


def test_bulk_grid_layout(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    async def many(_h, _p, on_progress=None, **_kw):
        return [HostHit(ip=f"10.0.0.{i}") for i in range(1, 9)]

    monkeypatch.setattr(scanner, "scan_python", many)
    scan(client)
    cid = canvas(client)
    ids = [h["id"] for h in pending(client)]
    client.post(
        "/api/discovery/hosts/bulk", json={"ids": ids, "action": "accept", "canvas_id": cid}
    )
    nodes = client.get(f"/api/canvases/{cid}/nodes").json()
    assert (nodes[5]["x"], nodes[5]["y"]) == (1100, 0)
    assert (nodes[6]["x"], nodes[6]["y"]) == (0, 140)


@pytest.mark.parametrize(
    "body",
    [
        {"cidr": "nope"},
        {"cidr": "10.0.0.0/16"},
        {"cidr": "fe80::/64"},
        {"cidr": "10.0.0.0/30", "ports": [0]},
        {"cidr": "10.0.0.0/30", "ports": [65536]},
        {"cidr": "10.0.0.0/30", "ports": list(range(1, 66))},
    ],
)
def test_bad_scan_requests(client: TestClient, body: dict) -> None:
    assert client.post("/api/discovery/scans", json=body).status_code == 422


def test_cancel_and_delete_scan(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    done = scan(client)
    assert client.post(f"/api/discovery/scans/{done['id']}/cancel").status_code == 409

    async def slow(_h, _p, on_progress=None, **_kw):
        await asyncio.sleep(30)

    monkeypatch.setattr(scanner, "scan_python", slow)
    res = client.post("/api/discovery/scans", json={"cidr": "10.0.0.0/29"})
    jid = res.json()["id"]
    res = client.post(f"/api/discovery/scans/{jid}/cancel")
    assert res.status_code == 200 and res.json()["status"] == "cancelled"
    time.sleep(0.1)
    assert client.get(f"/api/discovery/scans/{jid}").json()["status"] == "cancelled"
    assert client.delete(f"/api/discovery/scans/{done['id']}").status_code == 204
    assert all(h["job_id"] is None for h in pending(client))
    assert client.get(f"/api/discovery/scans/{done['id']}").status_code == 404


def test_scan_failure_is_recorded(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    async def boom(_h, _p, on_progress=None, **_kw):
        raise RuntimeError("kaput")

    monkeypatch.setattr(scanner, "scan_python", boom)
    job = scan(client)
    assert job["status"] == "failed" and "kaput" in job["error"]


def test_openapi_tag(client: TestClient) -> None:
    paths = client.get("/api/openapi.json").json()["paths"]
    found = {p for p, ops in paths.items() if p.startswith("/api/discovery")}
    assert len(found) == 9
    for p in found:
        for op in paths[p].values():
            assert op["tags"] == ["discovery"]
