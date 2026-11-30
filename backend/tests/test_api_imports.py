import json

from fastapi.testclient import TestClient
from sqlalchemy import func, select

from gridhaven.config import get_settings
from gridhaven.db import SessionLocal, get_engine
from gridhaven.models import Canvas, Link, Node, Zone
from gridhaven.seed import seed_demo

CSV = (
    "label,type,hostname,ip,zone\n"
    "pve-02,server,pve-02.lan,192.168.20.14,VLAN 20 Servers\n"
    "cam-garage,iot,,192.168.30.40,VLAN 30 IoT\n"
)


def seeded() -> int:
    with SessionLocal(bind=get_engine(get_settings().db_url)) as s:
        assert seed_demo(s)
        return s.scalar(select(Canvas.id))


def counts() -> tuple[int, int, int]:
    with SessionLocal(bind=get_engine(get_settings().db_url)) as s:
        return tuple(s.scalar(select(func.count()).select_from(m)) for m in (Node, Link, Zone))  # type: ignore[return-value]


def post(client: TestClient, cid: int, content: str, fmt: str = "csv", **kw):
    body = {"canvas_id": cid, "format": fmt, "content": content, **kw}
    return client.post("/api/imports", json=body)


def js(nodes: list[dict], links: list[dict] | None = None) -> str:
    return json.dumps({"nodes": nodes, "links": links or []})


def test_dry_run_changes_nothing(client: TestClient) -> None:
    cid = seeded()
    before = counts()
    res = post(client, cid, CSV)
    assert res.status_code == 200
    body = res.json()
    assert body["dry_run"] is True and body["committed"] is False
    assert body["summary"] == {
        "create": 2,
        "update": 0,
        "skip": 0,
        "error": 0,
        "links": 0,
        "zones": 0,
    }
    assert [r["row"] for r in body["rows"]] == [2, 3]
    assert counts() == before


def test_commit_creates_nodes_and_links(client: TestClient) -> None:
    cid = seeded()
    nodes = [
        {"label": "pve-02", "ip": "192.168.20.14", "zone": "VLAN 20 Servers"},
        {"label": "vm-x", "type": "vm", "parent": "pve-02"},
    ]
    links = [{"source": "core-sw", "target": "pve-02", "kind": "ethernet"}]
    res = post(client, cid, js(nodes, links), "json", dry_run=False)
    assert res.status_code == 200, res.text
    assert res.json()["committed"] is True and res.json()["summary"]["links"] == 1
    detail = client.get(f"/api/canvases/{cid}").json()
    assert len(detail["nodes"]) == 12 and len(detail["links"]) == 12
    by = {n["label"]: n for n in detail["nodes"]}
    assert by["vm-x"]["parent_id"] == by["pve-02"]["id"]
    assert by["pve-02"]["type"] == "server" and by["pve-02"]["zone_id"] is not None
    assert by["pve-02"]["meta"]["import"]["format"] == "json"
    assert by["pve-02"]["y"] >= 580 + 200 and by["vm-x"]["x"] == 220


def test_second_run_skips_and_update_changes_ip(client: TestClient) -> None:
    cid = seeded()
    assert post(client, cid, CSV, dry_run=False).status_code == 200
    again = post(client, cid, CSV, dry_run=False).json()
    assert again["summary"]["create"] == 0 and again["summary"]["skip"] == 2
    changed = CSV.replace("192.168.20.14", "192.168.20.99")
    assert post(client, cid, changed, mode="skip").json()["summary"]["skip"] == 2
    body = post(client, cid, changed, mode="update", dry_run=False).json()
    assert body["summary"]["update"] == 1 and body["summary"]["skip"] == 1
    row = next(r for r in body["rows"] if r["action"] == "update")
    assert row["changes"] == {"ip": ["192.168.20.14", "192.168.20.99"]}
    nodes = client.get(f"/api/canvases/{cid}").json()["nodes"]
    assert next(n for n in nodes if n["label"] == "pve-02")["ip"] == "192.168.20.99"


def test_commit_with_error_row_is_422_and_writes_nothing(client: TestClient) -> None:
    cid = seeded()
    before = counts()
    res = post(client, cid, "label,ip\nok,10.1.1.1\nbad,nope\n", dry_run=False)
    assert res.status_code == 422
    body = res.json()
    assert body["committed"] is False and body["summary"]["error"] == 1
    assert body["rows"][1]["errors"] == ["ip: not a valid address"]
    assert counts() == before


def test_unknown_zone_and_create_zones(client: TestClient) -> None:
    cid = seeded()
    csv = "label,zone\nnew-box,Lab\n"
    body = post(client, cid, csv).json()
    assert body["summary"]["error"] == 1 and body["rows"][0]["errors"][0].startswith("zone:")
    before = counts()
    body = post(client, cid, csv, create_zones=True).json()
    assert body["summary"]["zones"] == 1 and body["summary"]["error"] == 0
    assert counts() == before
    assert post(client, cid, csv, create_zones=True, dry_run=False).status_code == 200
    detail = client.get(f"/api/canvases/{cid}").json()
    lab = next(z for z in detail["zones"] if z["name"] == "Lab")
    assert next(n for n in detail["nodes"] if n["label"] == "new-box")["zone_id"] == lab["id"]


def test_links_unknown_label_existing_label_and_duplicates(client: TestClient) -> None:
    cid = seeded()
    links = [
        {"source": "core-sw", "target": "a"},
        {"source": "a", "target": "ghost"},
        {"source": "core-sw", "target": "nas-01"},
        {"source": "nas-01", "target": "core-sw"},
    ]
    body = post(client, cid, js([{"label": "a"}], links), "json").json()
    actions = [link["action"] for link in body["links"]]
    assert actions == ["create", "error", "skip", "skip"]
    assert "ghost" in body["links"][1]["errors"][0]
    assert body["summary"]["error"] == 1 and body["summary"]["links"] == 1


def test_duplicate_label_in_file(client: TestClient) -> None:
    body = post(client, seeded(), "label\na\nA\n").json()
    assert [r["action"] for r in body["rows"]] == ["create", "error"]


def test_http_errors(client: TestClient) -> None:
    cid = seeded()
    assert post(client, 999, CSV).status_code == 404
    res = post(client, cid, "{nope", "json")
    assert res.status_code == 422 and "malformed JSON" in res.json()["detail"]
    assert post(client, cid, "name\nx\n").status_code == 422
    assert post(client, cid, "label\n" + "a" * 1_000_001).status_code == 413
    assert post(client, cid, "label\n" + "a\n" * 2001).status_code == 413
