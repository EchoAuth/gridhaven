from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from test_api_cables import node
from test_api_racks import canvas

from gridhaven.api import domains as domains_api
from gridhaven.config import get_settings
from gridhaven.db import SessionLocal, get_engine
from gridhaven.models import Check, CheckKind

NOW = datetime(2026, 6, 1, 12, 0, tzinfo=UTC)

INGRESS = """
ingress:
  - hostname: grafana.example.home
    service: http://192.168.20.11:3000
  - hostname: ssh.example.home
    service: ssh://192.168.20.20:22
  - hostname: wiki.example.home
    service: http://10.9.9.9:80
  - service: http_status:404
"""


def domain(client: TestClient, cid: int, name: str = "example.home", **kw):  # type: ignore[no-untyped-def]
    return client.post("/api/domains", json={"canvas_id": cid, "name": name, **kw})


def set_ip(client: TestClient, cid: int, label: str, ip: str) -> dict:
    n = node(client, cid, label, None, "server")
    assert client.patch(f"/api/nodes/{n['id']}", json={"ip": ip}).status_code == 200
    return n


def exposure(client: TestClient, cid: int, **kw):  # type: ignore[no-untyped-def]
    return client.post("/api/exposures", json={"canvas_id": cid, "kind": "port_forward", **kw})


def test_requires_auth(anon_client: TestClient) -> None:
    for method, path in [
        ("get", "/api/domains?canvas_id=1"),
        ("post", "/api/domains"),
        ("get", "/api/domains/1"),
        ("patch", "/api/domains/1"),
        ("delete", "/api/domains/1"),
        ("get", "/api/domains/1/records"),
        ("post", "/api/domains/1/records"),
        ("patch", "/api/dns-records/1"),
        ("delete", "/api/dns-records/1"),
        ("get", "/api/exposures?canvas_id=1"),
        ("post", "/api/exposures"),
        ("patch", "/api/exposures/1"),
        ("delete", "/api/exposures/1"),
        ("post", "/api/exposures/ingress-import"),
        ("post", "/api/exposures/from-checks?canvas_id=1"),
    ]:
        assert getattr(anon_client, method)(path).status_code == 401, (method, path)


def test_expiry_states(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(domains_api, "utcnow", lambda: NOW)
    cid = canvas(client)
    cases = {"ok": 40, "warning": 20, "critical": 3, "expired": -1}
    for state, days in cases.items():
        when = (NOW + timedelta(days=days)).isoformat()
        res = domain(client, cid, f"{state}.test", expires_at=when)
        assert res.status_code == 201, res.text
        assert res.json()["expiry_state"] == state
        assert res.json()["days_left"] == days
    unknown = domain(client, cid, "unknown.test").json()
    assert unknown["expiry_state"] == "unknown"
    assert unknown["days_left"] is None
    names = [d["name"] for d in client.get(f"/api/domains?canvas_id={cid}").json()]
    assert names == sorted(names)


def test_domain_validation_and_duplicates(client: TestClient) -> None:
    a, b = canvas(client, "A"), canvas(client, "B")
    created = domain(client, a, " Example.Home. ")
    assert created.status_code == 201
    assert created.json()["name"] == "example.home"
    assert domain(client, a).status_code == 409
    assert domain(client, b).status_code == 201
    for bad in ["bad host", "a..b", "-x.test", ""]:
        assert domain(client, a, bad).status_code == 422, bad
    assert domain(client, 999).status_code == 404
    other = domain(client, a, "other.test").json()
    assert (
        client.patch(f"/api/domains/{other['id']}", json={"name": "example.home"}).status_code
        == 409
    )
    assert client.patch(f"/api/domains/{other['id']}", json={"registrar": None}).status_code == 422
    ok = client.patch(f"/api/domains/{other['id']}", json={"registrar": "R", "auto_renew": True})
    assert ok.json()["registrar"] == "R"
    assert client.get(f"/api/domains/{other['id']}").status_code == 200
    assert client.delete(f"/api/domains/{other['id']}").status_code == 204
    assert client.get(f"/api/domains/{other['id']}").status_code == 404


def test_records(client: TestClient) -> None:
    a, b = canvas(client, "A"), canvas(client, "B")
    d = domain(client, a).json()
    nas = set_ip(client, a, "nas", "192.168.20.20")
    foreign = set_ip(client, b, "far", "10.1.1.1")
    path = f"/api/domains/{d['id']}/records"

    bad = client.post(path, json={"name": "x", "type": "A", "value": "not-an-ip"})
    assert bad.status_code == 422
    assert client.post(path, json={"type": "AAAA", "value": "10.0.0.1"}).status_code == 422
    assert client.post(path, json={"type": "BOGUS", "value": "x"}).status_code == 422
    other = client.post(
        path, json={"name": "x", "type": "A", "value": "10.0.0.1", "node_id": foreign["id"]}
    )
    assert other.status_code == 422

    res = client.post(path, json={"name": "NAS", "type": "a", "value": "192.168.20.20"})
    assert res.status_code == 201, res.text
    rec = res.json()
    assert rec["fqdn"] == "nas.example.home"
    assert rec["node_id"] is None
    assert rec["node_label"] == "nas"
    apex = client.post(path, json={"type": "TXT", "value": "v=spf1 -all"}).json()
    assert apex["name"] == "@"
    assert apex["fqdn"] == "example.home"
    linked = client.post(
        path, json={"name": "n2", "type": "A", "value": "1.1.1.1", "node_id": nas["id"]}
    ).json()
    assert linked["node_label"] == "nas"
    assert [r["name"] for r in client.get(path).json()] == ["@", "n2", "nas"]
    assert client.get(f"/api/domains?canvas_id={a}").json()[0]["record_count"] == 3

    url = f"/api/dns-records/{rec['id']}"
    assert client.patch(url, json={"value": "nope"}).status_code == 422
    assert (
        client.patch(url, json={"type": "CNAME", "value": "target.test"}).json()["type"] == "CNAME"
    )
    assert client.patch(url, json={"node_id": foreign["id"]}).status_code == 422
    assert client.delete(url).status_code == 204
    assert client.delete(url).status_code == 404

    client.delete(f"/api/nodes/{nas['id']}")
    assert client.get(path).json()[-1]["node_id"] is None
    client.delete(f"/api/domains/{d['id']}")
    assert client.get(path).status_code == 404


def test_exposure_crud_validation_and_flags(client: TestClient) -> None:
    cid = canvas(client)
    other = canvas(client, "B")
    foreign = set_ip(client, other, "far", "10.1.1.1")
    nas = set_ip(client, cid, "nas", "192.168.20.20")
    assert exposure(client, cid, kind="tunnel").status_code == 422
    assert exposure(client, cid).status_code == 422
    assert exposure(client, cid, external_port=70000).status_code == 422
    assert exposure(client, cid, external_port=80, internal_port=0).status_code == 422
    assert exposure(client, cid, external_port=80, node_id=foreign["id"]).status_code == 422
    assert exposure(client, 999, external_port=80).status_code == 404

    res = exposure(
        client, cid, external_port=22, internal_port=22, node_id=nas["id"], intended=False
    )
    assert res.status_code == 201, res.text
    body = res.json()
    assert "unintended" in body["flags"] and "admin_port" in body["flags"]
    assert body["flagged"] is True
    assert body["node_label"] == "nas"
    fine = exposure(client, cid, external_port=8080, node_id=nas["id"]).json()
    assert fine["flags"] == [] and fine["flagged"] is False
    loose = exposure(client, cid, external_port=9000).json()
    assert loose["flags"] == ["no_target"]
    tunnel = exposure(
        client, cid, kind="tunnel", hostname="App.Example.Home.", node_id=nas["id"]
    ).json()
    assert tunnel["hostname"] == "app.example.home"
    assert tunnel["flags"] == ["unknown_domain"]
    domain(client, cid)
    listed = client.get(f"/api/exposures?canvas_id={cid}").json()
    assert next(e for e in listed if e["kind"] == "tunnel")["flags"] == []

    only = client.get(f"/api/exposures?canvas_id={cid}&unintended_only=true").json()
    assert [e["id"] for e in only] == [body["id"]]

    url = f"/api/exposures/{fine['id']}"
    assert client.patch(url, json={"kind": "tunnel"}).status_code == 422
    assert client.patch(url, json={"external_port": 0}).status_code == 422
    assert client.patch(url, json={"intended": False, "notes": "x"}).json()["intended"] is False
    assert client.patch(url, json={"intended": None}).status_code == 422
    assert client.delete(url).status_code == 204
    assert client.delete(url).status_code == 404

    client.delete(f"/api/nodes/{nas['id']}")
    after = client.get(f"/api/exposures?canvas_id={cid}").json()
    assert all(e["node_id"] is None for e in after)


def _import(client: TestClient, cid: int, content: str = INGRESS, dry: bool = False):  # type: ignore[no-untyped-def]
    return client.post(
        "/api/exposures/ingress-import", json={"canvas_id": cid, "content": content, "dry_run": dry}
    )


def test_ingress_import(client: TestClient) -> None:
    cid = canvas(client)
    nas = set_ip(client, cid, "nas", "192.168.20.20")

    dry = _import(client, cid, dry=True)
    assert dry.status_code == 200
    assert dry.json()["created"] == 3
    assert client.get(f"/api/exposures?canvas_id={cid}").json() == []

    first = _import(client, cid).json()
    assert (first["created"], first["unchanged"], first["errors"]) == (3, 0, [])
    assert all(
        e["intended"] is False and e["source"] == "tunnel_ingress" for e in first["exposures"]
    )
    by_host = {e["hostname"]: e for e in first["exposures"]}
    assert by_host["ssh.example.home"]["node_id"] == nas["id"]
    assert by_host["ssh.example.home"]["internal_port"] == 22
    assert by_host["grafana.example.home"]["node_id"] is None
    assert by_host["grafana.example.home"]["protocol"] == "http"

    again = _import(client, cid).json()
    assert (again["created"], again["unchanged"]) == (0, 3)
    assert len(client.get(f"/api/exposures?canvas_id={cid}").json()) == 3

    bad = _import(client, cid, "ingress: [")
    assert bad.status_code == 422
    assert _import(client, cid, "just text").status_code == 422
    partial = _import(client, cid, "ingress:\n  - hostname: a.x.test\n    service: junk\n").json()
    assert partial["created"] == 0 and partial["errors"][0]["index"] == 0
    assert _import(client, 999).status_code == 404
    huge = client.post(
        "/api/exposures/ingress-import",
        json={"canvas_id": cid, "content": "#" * (256 * 1024 + 1), "dry_run": True},
    )
    assert huge.status_code == 422


def test_from_checks(client: TestClient) -> None:
    cid = canvas(client)
    domain(client, cid)
    graf = set_ip(client, cid, "grafana", "192.168.20.11")
    with SessionLocal(bind=get_engine(get_settings().db_url)) as s:
        s.add_all(
            [
                Check(
                    node_id=graf["id"], kind=CheckKind.http, target="https://grafana.example.home/x"
                ),
                Check(node_id=graf["id"], kind=CheckKind.http, target="http://192.168.20.11:3000"),
                Check(node_id=graf["id"], kind=CheckKind.http, target="http://elsewhere.test"),
                Check(
                    node_id=graf["id"], kind=CheckKind.tcp, target="grafana.example.home", port=1
                ),
            ]
        )
        s.commit()
    res = client.post(f"/api/exposures/from-checks?canvas_id={cid}")
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["created"] == 1
    row = body["exposures"][0]
    assert (row["kind"], row["source"], row["intended"]) == ("other", "check", False)
    assert row["hostname"] == "grafana.example.home"
    assert row["external_port"] == 443 and row["node_id"] == graf["id"]
    assert client.post(f"/api/exposures/from-checks?canvas_id={cid}").json()["created"] == 0
    assert client.post("/api/exposures/from-checks?canvas_id=999").status_code == 404
