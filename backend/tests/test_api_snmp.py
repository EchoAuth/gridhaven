import asyncio
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from snmpfake import FakeClient, SnmpTimeout, switch_tables
from sqlalchemy import func, select

from gridhaven.crypto import decrypt
from gridhaven.db import SessionLocal, get_engine
from gridhaven.models import Node, NodePort, PortSource, SnmpConfig
from gridhaven.snmp import client as snmp_client
from gridhaven.snmp import mibs
from gridhaven.snmp.poller import poll_due

COMMUNITY = "s3cret-community"
V2 = {"version": "2c", "community": COMMUNITY, "host": "192.0.2.10"}


def setup(client: TestClient) -> tuple[int, dict]:
    model = {
        "slug": "snmp-sw",
        "vendor": "Acme",
        "name": "Box",
        "kind": "switch",
        "height_u": 1,
        "groups": [{"id": "lan", "type": "rj45", "count": 4}],
    }
    assert client.post("/api/models", json=model).status_code == 201
    cid = client.post("/api/canvases", json={"name": "Lab"}).json()["id"]
    sw = client.post(
        f"/api/canvases/{cid}/nodes",
        json={"type": "switch", "label": "core-sw", "model_slug": "snmp-sw"},
    ).json()
    return cid, sw


def use(monkeypatch: pytest.MonkeyPatch, fake: FakeClient) -> None:
    monkeypatch.setattr(snmp_client, "client_factory", lambda cfg, secrets: fake)


def ports(client: TestClient, node_id: int) -> list[dict]:
    return client.get(f"/api/nodes/{node_id}/ports").json()["ports"]


def test_put_get_hides_secret(client: TestClient) -> None:
    _, sw = setup(client)
    url = f"/api/nodes/{sw['id']}/snmp"
    assert client.get(url).status_code == 404
    res = client.put(url, json=V2)
    assert res.status_code == 200
    got = client.get(url).json()
    assert got["has_secret"] is True and got["node_id"] == sw["id"] and got["port"] == 161
    assert COMMUNITY not in res.text + str(got)
    assert not {"community", "v3_auth_key", "v3_priv_key", "secret_enc"} & got.keys()
    with SessionLocal(bind=get_engine()) as s:
        cfg = s.scalar(select(SnmpConfig))
        assert COMMUNITY not in cfg.secret_enc
        assert COMMUNITY in decrypt(cfg.secret_enc)


def test_put_validation(client: TestClient) -> None:
    _, sw = setup(client)
    url = f"/api/nodes/{sw['id']}/snmp"
    assert client.put(url, json={"version": "2c"}).status_code == 422
    assert client.put(url, json={"version": "3", "v3_user": "u"}).status_code == 422
    v3 = {"version": "3", "v3_user": "u", "v3_auth_key": "authkey123"}
    assert client.put(url, json=v3).status_code == 422  # priv defaults to aes: needs a key
    ok = client.put(url, json=v3 | {"v3_priv_key": "privkey123"})
    assert ok.status_code == 200 and ok.json()["v3_user"] == "u"
    assert client.put(url, json=v3 | {"v3_priv_proto": "none"}).status_code == 200
    assert (
        client.put(url, json={"version": "2c", "community": "x", "interval_s": 5}).status_code
        == 422
    )
    assert client.put(url, json={"version": "2c", "community": "x", "port": 0}).status_code == 422
    assert client.put("/api/nodes/999/snmp", json=V2).status_code == 404


def test_put_keeps_secret(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _, sw = setup(client)
    url = f"/api/nodes/{sw['id']}/snmp"
    client.put(url, json=V2)
    res = client.put(url, json={"version": "2c", "host": "192.0.2.11", "interval_s": 120})
    assert res.status_code == 200 and res.json()["has_secret"] is True
    seen: list[dict] = []

    def factory(cfg, secrets):
        seen.append(secrets)
        return FakeClient(switch_tables())

    monkeypatch.setattr(snmp_client, "client_factory", factory)
    assert client.post(f"{url}/poll").json()["ok"] is True
    assert seen == [{"community": COMMUNITY}]


def test_poll_writes_observations(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    cid, sw = setup(client)
    peer = client.post(
        f"/api/canvases/{cid}/nodes",
        json={"type": "server", "label": "edge-sw", "mac": "aa:bb:cc:dd:ee:ff"},
    ).json()
    other = client.post(
        f"/api/canvases/{cid}/nodes",
        json={"type": "server", "label": "nas", "mac": "02:00:00:00:00:09"},
    ).json()
    tables = switch_tables(
        **{
            mibs.LLDP_REM_CHASSIS: {"0.1.1": b"\x00" * 6},
            mibs.LLDP_REM_SYSNAME: {"0.1.1": b"edge-sw"},
            mibs.BRIDGE_FDB_PORT: {"2.0.0.0.0.9": 2},
        }
    )
    use(monkeypatch, FakeClient(tables))
    url = f"/api/nodes/{sw['id']}/snmp"
    client.put(url, json=V2)
    res = client.post(f"{url}/poll")
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["ok"] is True and data["error"] == ""
    assert data["ports_matched"] == 2 and data["ports_unmatched"] == ["Vl1"]
    assert data["snmp"]["accepted"] == 2 and data["lldp"]["resolved"] == 1

    row = ports(client, sw["id"])[0]
    by_source = {o["source"]: o for o in row["sources"]}
    assert by_source["snmp"]["state"] == "up" and by_source["snmp"]["speed_mbps"] == 1000
    assert row["description"] == "uplink"
    assert by_source["lldp"]["connected_node_id"] == peer["id"]
    assert row["connected"]["node_id"] == peer["id"]
    assert ports(client, sw["id"])[1]["state"] == "disabled"

    # the FDB MAC is not a model port MAC here; use the second poll to test the mac source
    got = client.get(url).json()
    assert got["last_ok_at"] and got["last_error"] == ""
    assert other["id"]


def test_mac_observation_connects_node(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    cid, sw = setup(client)
    nas = client.post(
        f"/api/canvases/{cid}/nodes",
        json={"type": "server", "label": "nas", "mac": "02:00:00:00:00:09"},
    ).json()
    tables = switch_tables(**{mibs.BRIDGE_FDB_PORT: {"2.0.0.0.0.9": 1}})
    use(monkeypatch, FakeClient(tables))
    url = f"/api/nodes/{sw['id']}/snmp"
    client.put(url, json=V2)
    res = client.post(f"{url}/poll").json()
    assert res["mac"]["resolved"] == 1 and res["lldp"] is None
    row = ports(client, sw["id"])[0]
    mac = next(o for o in row["sources"] if o["source"] == "mac")
    assert mac["connected_node_id"] == nas["id"] and mac["remote_macs"] == ["02:00:00:00:00:09"]


def test_second_poll_removes_gone_port(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _, sw = setup(client)
    url = f"/api/nodes/{sw['id']}/snmp"
    client.put(url, json=V2)
    client.put(f"/api/nodes/{sw['id']}/ports/lan/2", json={"description": "manual"})
    use(monkeypatch, FakeClient(switch_tables()))
    client.post(f"{url}/poll")
    nodes_snmp = lambda: _count(PortSource.snmp)  # noqa: E731
    assert nodes_snmp() == 2
    gone = switch_tables()
    for table in (mibs.IF_NAME, mibs.IF_DESCR):
        gone[table].pop("2")
    use(monkeypatch, FakeClient(gone))
    res = client.post(f"{url}/poll").json()
    assert res["snmp"]["removed"] == 1 and nodes_snmp() == 1
    assert _count(PortSource.manual) == 1


def _count(source: PortSource) -> int:
    with SessionLocal(bind=get_engine()) as s:
        return s.scalar(select(func.count()).select_from(NodePort).where(NodePort.source == source))


def test_timeout_error_has_no_secret(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _, sw = setup(client)
    url = f"/api/nodes/{sw['id']}/snmp"
    client.put(url, json=V2)
    use(monkeypatch, FakeClient({}, fail=SnmpTimeout(f"no response from {COMMUNITY}")))
    res = client.post(f"{url}/poll").json()
    assert res["ok"] is False and res["error"] and COMMUNITY not in res["error"]
    got = client.get(url).json()
    assert got["last_error"] and COMMUNITY not in got["last_error"]
    assert got["last_poll_at"] and got["last_ok_at"] is None


def test_poll_needs_model_and_config(client: TestClient) -> None:
    cid, sw = setup(client)
    bare = client.post(f"/api/canvases/{cid}/nodes", json={"type": "vm", "label": "bare"}).json()
    url = f"/api/nodes/{bare['id']}/snmp"
    assert client.post(f"{url}/poll").status_code == 404
    assert client.put(url, json=V2).status_code == 200
    assert client.post(f"{url}/poll").status_code == 409
    assert client.post(f"/api/nodes/{sw['id']}/snmp/poll").status_code == 404


def test_test_endpoint_writes_nothing(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _, sw = setup(client)
    url = f"/api/nodes/{sw['id']}/snmp"
    client.put(url, json=V2)
    use(monkeypatch, FakeClient(switch_tables()))
    res = client.post(f"{url}/test").json()
    assert res == {
        "ok": True,
        "sys_name": "core-sw",
        "sys_descr": "Acme switch",
        "interfaces": 3,
        "error": "",
    }
    assert _count(PortSource.snmp) == 0
    use(monkeypatch, FakeClient({}, fail=SnmpTimeout("no response")))
    bad = client.post(f"{url}/test").json()
    assert bad["ok"] is False and bad["error"]


def test_missing_host(client: TestClient) -> None:
    _, sw = setup(client)
    url = f"/api/nodes/{sw['id']}/snmp"
    client.put(url, json={"version": "2c", "community": COMMUNITY})
    res = client.post(f"{url}/test").json()
    assert res["ok"] is False and "host" in res["error"].lower()


def test_auth_and_cascade(client: TestClient, anon_client: TestClient) -> None:
    _, sw = setup(client)
    url = f"/api/nodes/{sw['id']}/snmp"
    client.put(url, json=V2)
    key = client.post("/api/share").json()["key"]
    for c, headers in ((client, {"X-Share-Key": key}),):
        cookies = dict(c.cookies)
        c.cookies.clear()
        for method, path in (
            ("get", url),
            ("put", url),
            ("delete", url),
            ("post", f"{url}/test"),
            ("post", f"{url}/poll"),
        ):
            kw = {"json": V2} if method == "put" else {}
            assert getattr(c, method)(path, headers=headers, **kw).status_code == 403, path
            assert getattr(c, method)(path, **kw).status_code == 401, path
        c.cookies.update(cookies)
    assert client.delete(url).status_code == 204
    assert client.delete(url).status_code == 404
    client.put(url, json=V2)
    assert client.delete(f"/api/nodes/{sw['id']}").status_code == 204
    with SessionLocal(bind=get_engine()) as s:
        assert s.scalar(select(func.count()).select_from(SnmpConfig)) == 0


def test_http_ingest_still_rejects_snmp(client: TestClient) -> None:
    _, sw = setup(client)
    res = client.post(
        f"/api/nodes/{sw['id']}/ports/observations",
        json={"source": "snmp", "items": [{"port": "lan:1"}]},
    )
    assert res.status_code == 422


def test_poll_due(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    cid, a = setup(client)

    def mk(label: str) -> dict:
        return client.post(
            f"/api/canvases/{cid}/nodes",
            json={"type": "switch", "label": label, "model_slug": "snmp-sw"},
        ).json()

    b, c, d = mk("b"), mk("c"), mk("d")
    for n in (a, b, c, d):
        client.put(f"/api/nodes/{n['id']}/snmp", json=V2)
    client.put(f"/api/nodes/{c['id']}/snmp", json=V2 | {"enabled": False})
    now = datetime(2030, 1, 1, tzinfo=UTC)
    with SessionLocal(bind=get_engine()) as s:
        for cfg in s.scalars(select(SnmpConfig)):
            if cfg.node_id == b["id"]:
                cfg.last_poll_at = now - timedelta(seconds=299)  # not due yet
            if cfg.node_id == d["id"]:
                cfg.last_poll_at = now - timedelta(seconds=300)  # due
        s.commit()
    polled: list[str] = []
    running = peak = 0

    class Slow(FakeClient):
        async def walk(self, oid):
            nonlocal running, peak
            running += 1
            peak = max(peak, running)
            await asyncio.sleep(0)
            running -= 1
            return await super().walk(oid)

    def factory(cfg, secrets):
        polled.append(cfg.host)
        return Slow(switch_tables())

    monkeypatch.setattr(snmp_client, "client_factory", factory)
    engine = get_engine()

    def sessions():
        return SessionLocal(bind=engine)

    assert asyncio.run(poll_due(sessions, now)) == 2  # a (never polled) and d
    assert len(polled) == 2 and peak <= 4
    with SessionLocal(bind=engine) as s:
        by = {
            n: s.scalar(select(SnmpConfig).where(SnmpConfig.node_id == n))
            for n in (a["id"], b["id"], c["id"], d["id"])
        }
        assert by[a["id"]].last_poll_at is not None and by[d["id"]].last_ok_at is not None
        assert by[b["id"]].last_poll_at is not None and by[b["id"]].last_ok_at is None
        assert by[c["id"]].last_poll_at is None
        assert s.get(Node, a["id"]) is not None


def test_validation_error_does_not_echo_secrets(client: TestClient) -> None:
    _, sw = setup(client)
    url = f"/api/nodes/{sw['id']}/snmp"
    short = "short7!"
    long_community = "x" * 70
    res = client.put(url, json={"version": "3", "v3_user": "u", "v3_auth_key": short})
    assert res.status_code == 422 and short not in res.text
    res = client.put(url, json={"version": "2c", "community": long_community})
    assert res.status_code == 422 and long_community not in res.text
