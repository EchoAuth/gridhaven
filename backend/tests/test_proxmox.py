import logging

import httpx
import pytest
from fastapi.testclient import TestClient

from gridhaven.discovery import proxmox
from gridhaven.models import Link

SECRET = "s3cr3t-uuid-0000"
BODY = {
    "base_url": "https://pve.lan:8006",
    "token_id": "gridhaven@pve!ro",
    "secret": SECRET,
    "verify_tls": False,
}
seen_auth: list[str] = []


def _ok(data):
    return httpx.Response(200, json={"data": data})


def handler(request: httpx.Request) -> httpx.Response:
    seen_auth.append(request.headers.get("authorization", ""))
    path = request.url.path.removeprefix("/api2/json")
    table = {
        "/cluster/status": [
            {"type": "cluster", "name": "lab"},
            {"type": "node", "name": "pve1", "ip": "10.0.0.11"},
            {"type": "node", "name": "pve2", "ip": "10.0.0.12"},
        ],
        "/nodes": [
            {"node": "pve1", "status": "online", "maxcpu": 8, "maxmem": 100},
            {"node": "pve2", "status": "online", "maxcpu": 4, "maxmem": 50},
        ],
        "/nodes/pve1/qemu": [
            {"vmid": 100, "name": "web", "status": "running", "cpus": 2, "maxmem": 4},
            {"vmid": 101, "name": "tpl", "status": "stopped", "template": 1},
            {"vmid": 102, "name": "noagent", "status": "running", "cpus": 1, "maxmem": 2},
        ],
        "/nodes/pve1/lxc": [],
        "/nodes/pve2/qemu": [],
        "/nodes/pve2/lxc": [{"vmid": 200, "name": "dns", "status": "running", "cpus": 1}],
        "/nodes/pve1/qemu/100/agent/network-get-interfaces": {
            "result": [
                {
                    "name": "lo",
                    "ip-addresses": [{"ip-address": "127.0.0.1", "ip-address-type": "ipv4"}],
                },
                {
                    "name": "eth0",
                    "ip-addresses": [{"ip-address": "10.0.0.50", "ip-address-type": "ipv4"}],
                },
            ]
        },
        "/nodes/pve2/lxc/200/interfaces": [
            {"name": "lo", "inet": "127.0.0.1/8"},
            {"name": "eth0", "inet": "10.0.0.60/24"},
        ],
    }
    if path == "/nodes/pve1/qemu/102/agent/network-get-interfaces":
        return httpx.Response(500, text="agent not running")
    if path in table:
        return _ok(table[path])
    return httpx.Response(404)


def mock() -> httpx.MockTransport:
    return httpx.MockTransport(handler)


@pytest.fixture
def transport(monkeypatch: pytest.MonkeyPatch) -> dict:
    state: dict = {"t": mock()}
    real = proxmox.fetch_inventory

    async def patched(base_url, token_id, secret, verify_tls=True, transport=None):
        return await real(base_url, token_id, secret, verify_tls, transport=state["t"])

    monkeypatch.setattr(proxmox, "fetch_inventory", patched)
    return state


async def test_fetch_inventory() -> None:
    seen_auth.clear()
    items = await proxmox.fetch_inventory(
        "https://pve.lan:8006/", "gridhaven@pve!ro", SECRET, transport=mock()
    )
    by_key = {i.key: i for i in items}
    assert len(items) == 5
    assert {i.key: i.kind for i in items} == {
        "pve:pve1": "node",
        "pve:pve2": "node",
        "pve:pve1/100": "qemu",
        "pve:pve1/102": "qemu",
        "pve:pve2/200": "lxc",
    }
    assert by_key["pve:pve1"].ip == "10.0.0.11" and by_key["pve:pve1"].parent_key is None
    assert by_key["pve:pve1/100"].ip == "10.0.0.50"
    assert by_key["pve:pve1/100"].parent_key == "pve:pve1"
    assert by_key["pve:pve1/102"].ip == ""
    assert by_key["pve:pve2/200"].ip == "10.0.0.60" and by_key["pve:pve2/200"].vmid == 200
    assert set(seen_auth) == {f"PVEAPIToken=gridhaven@pve!ro={SECRET}"}


def test_import_twice_and_no_secret(
    client: TestClient, transport: dict, session, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    res = client.post("/api/discovery/proxmox", json=BODY)
    assert res.status_code == 200 and SECRET not in res.text
    assert res.json() == {"created": 5, "updated": 0, "nodes": 2, "vms": 2, "containers": 1}
    res = client.post("/api/discovery/proxmox", json=BODY)
    assert res.json()["created"] == 0 and res.json()["updated"] == 5
    rows = client.get("/api/discovery/hosts", params={"status": "pending"}).json()
    assert len(rows) == 5 and SECRET not in str(rows)
    assert rows[0]["meta"]["proxmox"]["key"] == "pve:pve1"
    assert {r["suggested_type"] for r in rows} == {"server", "vm", "container"}
    assert SECRET not in caplog.text
    from sqlalchemy import text

    from gridhaven.db import SessionLocal, get_engine

    with SessionLocal(bind=get_engine()) as s:
        for table in ("settings", "discovered_hosts"):
            dump = str(s.execute(text(f"SELECT * FROM {table}")).all())  # noqa: S608
            assert SECRET not in dump


def test_rejected_and_unreachable(
    client: TestClient, transport: dict, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    transport["t"] = httpx.MockTransport(lambda r: httpx.Response(401))
    res = client.post("/api/discovery/proxmox", json=BODY)
    assert res.status_code == 502
    assert res.json() == {"detail": "Proxmox rejected the token (HTTP 401)"}

    def boom(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused", request=request)

    transport["t"] = httpx.MockTransport(boom)
    res = client.post("/api/discovery/proxmox", json=BODY)
    assert res.status_code == 502
    assert res.json() == {"detail": "could not reach https://pve.lan:8006"}
    assert SECRET not in res.text and SECRET not in caplog.text


@pytest.mark.parametrize(
    "patch", [{"token_id": "noexclaim"}, {"base_url": "pve.lan"}, {"token_id": "a@b!"}]
)
def test_validation(client: TestClient, transport: dict, patch: dict) -> None:
    assert client.post("/api/discovery/proxmox", json={**BODY, **patch}).status_code == 422


def _setup(client: TestClient) -> tuple[int, dict[str, dict]]:
    cid = client.post("/api/canvases", json={"name": "Lab"}).json()["id"]
    client.post("/api/discovery/proxmox", json=BODY)
    rows = client.get("/api/discovery/hosts", params={"status": "pending"}).json()
    return cid, {r["meta"]["proxmox"]["key"]: r for r in rows}


def _accept(client: TestClient, host: dict, cid: int) -> dict:
    res = client.post(f"/api/discovery/hosts/{host['id']}/accept", json={"canvas_id": cid})
    assert res.status_code == 201, res.text
    return res.json()


def _links(client: TestClient) -> list[Link]:
    from gridhaven.db import SessionLocal, get_engine

    with SessionLocal(bind=get_engine()) as s:
        links = list(s.query(Link))
        s.expunge_all()
        return links


def test_accept_guest_after_host(client: TestClient, transport: dict) -> None:
    cid, rows = _setup(client)
    host = _accept(client, rows["pve:pve1"], cid)
    assert _links(client) == []
    vm = _accept(client, rows["pve:pve1/100"], cid)
    assert vm["meta"]["proxmox"]["key"] == "pve:pve1/100"
    links = _links(client)
    assert len(links) == 1
    assert (links[0].source_id, links[0].target_id) == (host["id"], vm["id"])
    assert links[0].kind == "virtual"


def test_accept_host_after_guest(client: TestClient, transport: dict) -> None:
    cid, rows = _setup(client)
    vm = _accept(client, rows["pve:pve1/100"], cid)
    assert _links(client) == []
    host = _accept(client, rows["pve:pve1"], cid)
    links = _links(client)
    assert [(link.source_id, link.target_id) for link in links] == [(host["id"], vm["id"])]


def test_bulk_accept_three_links(client: TestClient, transport: dict) -> None:
    cid, rows = _setup(client)
    ids = [r["id"] for r in reversed(list(rows.values()))]
    res = client.post(
        "/api/discovery/hosts/bulk", json={"ids": ids, "action": "accept", "canvas_id": cid}
    )
    assert res.status_code == 200 and len(res.json()["accepted"]) == 5
    assert len(_links(client)) == 3


def test_other_canvas_no_link(client: TestClient, transport: dict) -> None:
    cid, rows = _setup(client)
    other = client.post("/api/canvases", json={"name": "Other"}).json()["id"]
    _accept(client, rows["pve:pve1"], other)
    _accept(client, rows["pve:pve1/100"], cid)
    assert _links(client) == []
