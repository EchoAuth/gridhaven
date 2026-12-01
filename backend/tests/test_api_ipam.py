from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient
from test_api_cables import node
from test_api_racks import canvas

from gridhaven.db import SessionLocal, get_engine
from gridhaven.seed import seed_demo


def vlan(client: TestClient, cid: int, vid: int = 10, **kw):  # type: ignore[no-untyped-def]
    return client.post("/api/vlans", json={"canvas_id": cid, "vid": vid, "name": f"v{vid}", **kw})


def subnet(client: TestClient, cid: int, cidr: str = "10.0.0.0/24", **kw):  # type: ignore[no-untyped-def]
    return client.post("/api/subnets", json={"canvas_id": cid, "cidr": cidr, **kw})


def set_node(
    client: TestClient, cid: int, label: str, ip: str, mac: str = "", type_: str = "server"
):  # type: ignore[no-untyped-def]
    n = node(client, cid, label, None, type_)
    res = client.patch(f"/api/nodes/{n['id']}", json={"ip": ip, "mac": mac})
    assert res.status_code == 200, res.text
    return n


def do_import(client: TestClient, cid: int, content: str, fmt: str = "csv", dry: bool = False):  # type: ignore[no-untyped-def]
    return client.post(
        "/api/ip/leases/import",
        json={"canvas_id": cid, "format": fmt, "content": content, "dry_run": dry},
    )


def csv_rows(*rows: str) -> str:
    return "ip,mac,hostname,expires\n" + "\n".join(rows) + "\n"


def future() -> str:
    return (datetime.now(UTC) + timedelta(days=1)).isoformat()


def past() -> str:
    return (datetime.now(UTC) - timedelta(days=1)).isoformat()


def test_requires_auth(anon_client: TestClient) -> None:
    for method, path in [
        ("get", "/api/vlans?canvas_id=1"),
        ("post", "/api/vlans"),
        ("patch", "/api/vlans/1"),
        ("delete", "/api/vlans/1"),
        ("get", "/api/subnets?canvas_id=1"),
        ("post", "/api/subnets"),
        ("get", "/api/subnets/1"),
        ("patch", "/api/subnets/1"),
        ("delete", "/api/subnets/1"),
        ("get", "/api/subnets/1/addresses"),
        ("get", "/api/ip/conflicts?canvas_id=1"),
        ("get", "/api/ip/leases?canvas_id=1"),
        ("delete", "/api/ip/leases/1"),
        ("post", "/api/ip/leases/import"),
    ]:
        assert getattr(anon_client, method)(path).status_code == 401, (method, path)


def test_vlan_crud(client: TestClient) -> None:
    cid = canvas(client)
    res = vlan(client, cid, 20)
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["subnet_count"] == 0 and body["notes"] == ""
    assert vlan(client, cid, 20).status_code == 409
    assert vlan(client, cid, 5000).status_code == 422
    assert vlan(client, cid, 0).status_code == 422
    assert vlan(client, canvas(client, "Other"), 20).status_code == 201
    vlan(client, cid, 10)
    assert [v["vid"] for v in client.get(f"/api/vlans?canvas_id={cid}").json()] == [10, 20]
    res = client.patch(f"/api/vlans/{body['id']}", json={"name": "servers", "vid": 21})
    assert res.json()["name"] == "servers" and res.json()["vid"] == 21
    assert client.patch(f"/api/vlans/{body['id']}", json={"vid": 10}).status_code == 409
    assert client.patch(f"/api/vlans/{body['id']}", json={"name": None}).status_code == 422
    assert client.patch("/api/vlans/9999", json={"name": "x"}).status_code == 404
    assert vlan(client, 9999, 3).status_code == 404


def test_delete_vlan_keeps_subnets(client: TestClient) -> None:
    cid = canvas(client)
    v = vlan(client, cid, 20).json()
    s = subnet(client, cid, vlan_id=v["id"]).json()
    assert s["vlan_vid"] == 20
    assert client.get(f"/api/vlans?canvas_id={cid}").json()[0]["subnet_count"] == 1
    assert client.delete(f"/api/vlans/{v['id']}").status_code == 204
    kept = client.get(f"/api/subnets/{s['id']}").json()
    assert kept["vlan_id"] is None and kept["vlan_vid"] is None


def test_subnet_crud_and_sort(client: TestClient) -> None:
    cid = canvas(client)
    res = subnet(client, cid, "10.0.20.5/24", name="b")
    assert res.status_code == 201, res.text
    assert res.json()["cidr"] == "10.0.20.0/24"
    subnet(client, cid, "10.0.3.0/24", name="a")
    subnet(client, cid, "fd00::/64", name="v6")
    listed = client.get(f"/api/subnets?canvas_id={cid}").json()
    assert [s["cidr"] for s in listed] == ["10.0.3.0/24", "10.0.20.0/24", "fd00::/64"]
    sid = listed[0]["id"]
    res = client.patch(
        f"/api/subnets/{sid}",
        json={"gateway": "10.0.3.1", "dhcp_start": "10.0.3.100", "dhcp_end": "10.0.3.199"},
    )
    assert res.status_code == 200, res.text
    assert res.json()["gateway"] == "10.0.3.1"
    assert client.get("/api/subnets/9999").status_code == 404
    assert client.delete(f"/api/subnets/{sid}").status_code == 204
    assert client.get(f"/api/subnets/{sid}").status_code == 404


def test_subnet_validation(client: TestClient) -> None:
    cid = canvas(client)
    assert subnet(client, cid, "garbage").status_code == 422
    assert subnet(client, cid).status_code == 201
    assert subnet(client, cid).status_code == 409
    assert subnet(client, cid, "10.0.0.128/25").status_code == 422
    assert subnet(client, cid, "10.0.0.0/16").status_code == 422
    assert subnet(client, cid, "10.1.0.0/24", gateway="10.2.0.1").status_code == 422
    assert subnet(client, cid, "10.1.0.0/24", gateway="nope").status_code == 422
    assert subnet(client, cid, "10.1.0.0/24", dhcp_start="10.2.0.1").status_code == 422
    bad = subnet(client, cid, "10.1.0.0/24", dhcp_start="10.1.0.9", dhcp_end="10.1.0.2")
    assert bad.status_code == 422
    assert subnet(client, cid, "10.1.0.0/24", vlan_id=9999).status_code == 422
    other = canvas(client, "Other")
    foreign = vlan(client, other, 7).json()["id"]
    assert subnet(client, cid, "10.1.0.0/24", vlan_id=foreign).status_code == 422
    assert subnet(client, other).status_code == 201


def test_subnet_update_revalidates(client: TestClient) -> None:
    cid = canvas(client)
    a = subnet(client, cid, gateway="10.0.0.1").json()
    b = subnet(client, cid, "10.0.1.0/24").json()
    assert client.patch(f"/api/subnets/{b['id']}", json={"cidr": "10.0.0.0/25"}).status_code == 422
    assert client.patch(f"/api/subnets/{b['id']}", json={"cidr": "10.0.0.0/24"}).status_code == 409
    assert client.patch(f"/api/subnets/{a['id']}", json={"cidr": "10.9.0.0/24"}).status_code == 422
    assert client.patch(f"/api/subnets/{a['id']}", json={"gateway": ""}).status_code == 200
    res = client.patch(f"/api/subnets/{a['id']}", json={"cidr": "10.9.0.0/24"})
    assert res.status_code == 200 and res.json()["cidr"] == "10.9.0.0/24"
    assert client.patch(f"/api/subnets/{a['id']}", json={"cidr": None}).status_code == 422


def test_used_and_free(client: TestClient) -> None:
    cid = canvas(client)
    sid = subnet(client, cid).json()["id"]
    for i in (1, 2, 3):
        set_node(client, cid, f"n{i}", f"10.0.0.{i}")
    set_node(client, cid, "elsewhere", "172.16.0.1")
    res = do_import(
        client,
        cid,
        csv_rows(
            f"10.0.0.50,aa:aa:aa:aa:aa:01,live,{future()}",
            f"10.0.0.51,aa:aa:aa:aa:aa:02,dead,{past()}",
        ),
    )
    assert res.status_code == 200 and res.json()["created"] == 2
    s = client.get(f"/api/subnets/{sid}").json()
    assert (s["size"], s["used"], s["free"]) == (254, 4, 250)
    assert s["utilisation"] == 4 / 254 and s["conflict_count"] == 0
    ips = [a["ip"] for a in client.get(f"/api/subnets/{sid}/addresses").json()]
    assert ips == ["10.0.0.1", "10.0.0.2", "10.0.0.3", "10.0.0.50"]


def test_addresses_include_gateway(client: TestClient) -> None:
    cid = canvas(client)
    sid = subnet(
        client, cid, gateway="10.0.0.1", dhcp_start="10.0.0.100", dhcp_end="10.0.0.199"
    ).json()["id"]
    do_import(client, cid, csv_rows(f"10.0.0.120,aa:aa:aa:aa:aa:01,phone,{future()}"))
    rows = client.get(f"/api/subnets/{sid}/addresses").json()
    assert [(r["ip"], r["is_gateway"], r["in_dhcp_range"]) for r in rows] == [
        ("10.0.0.1", True, False),
        ("10.0.0.120", False, True),
    ]
    assert rows[1]["lease_hostname"] == "phone" and rows[1]["lease_source"] == "dhcp"
    assert rows[1]["node_id"] is None


def test_conflicts(client: TestClient) -> None:
    cid = canvas(client)
    a = set_node(client, cid, "a", "10.0.0.5", "aa:aa:aa:aa:aa:05")
    b = set_node(client, cid, "b", "10.0.0.5")
    set_node(client, cid, "svc", "10.0.0.5", type_="service")
    found = client.get(f"/api/ip/conflicts?canvas_id={cid}").json()
    assert len(found) == 1 and found[0]["kind"] == "duplicate_node_ip"
    assert found[0]["node_ids"] == [a["id"], b["id"]]
    sid = subnet(client, cid).json()["id"]
    assert client.get(f"/api/subnets/{sid}").json()["conflict_count"] == 1
    assert client.get(f"/api/subnets/{sid}/addresses").json()[0]["conflict"] is True
    do_import(client, cid, csv_rows("10.0.0.5,bb:bb:bb:bb:bb:05,rogue,"))
    kinds = {c["kind"] for c in client.get(f"/api/ip/conflicts?canvas_id={cid}").json()}
    assert kinds == {"duplicate_node_ip", "lease_mac_mismatch"}


def test_demo_seed_has_no_conflicts(client: TestClient) -> None:
    with SessionLocal(bind=get_engine()) as session:
        assert seed_demo(session)
    cid = client.get("/api/canvases").json()[0]["id"]
    assert client.get(f"/api/ip/conflicts?canvas_id={cid}").json() == []
    subnets = client.get(f"/api/subnets?canvas_id={cid}").json()
    assert [s["cidr"] for s in subnets] == ["192.168.1.0/24", "192.168.20.0/24", "192.168.30.0/24"]
    assert [s["vlan_vid"] for s in subnets] == [1, 20, 30]
    assert all(s["gateway"].endswith(".1") and s["conflict_count"] == 0 for s in subnets)
    servers = subnets[1]
    assert servers["dhcp_start"] == "192.168.20.100" and servers["used"] == 5
    vlans = client.get(f"/api/vlans?canvas_id={cid}").json()
    assert [(v["vid"], v["name"], v["subnet_count"]) for v in vlans] == [
        (1, "lan", 1),
        (20, "servers", 1),
        (30, "iot", 1),
    ]


def test_import_dry_run_then_real_then_unchanged(client: TestClient) -> None:
    cid = canvas(client)
    data = csv_rows("10.0.0.7,aa:aa:aa:aa:aa:07,box,", "10.0.0.8,aa:aa:aa:aa:aa:08,,", "bad,x,y,")
    res = do_import(client, cid, data, dry=True)
    body = res.json()
    assert (body["created"], body["updated"], body["unchanged"]) == (2, 0, 0)
    assert [e["line"] for e in body["errors"]] == [4]
    assert client.get(f"/api/ip/leases?canvas_id={cid}").json() == []
    assert do_import(client, cid, data).json()["created"] == 2
    again = do_import(client, cid, data).json()
    assert (again["created"], again["updated"], again["unchanged"]) == (0, 0, 2)
    changed = do_import(client, cid, csv_rows("10.0.0.7,aa:aa:aa:aa:aa:07,renamed,")).json()
    assert (changed["created"], changed["updated"], changed["unchanged"]) == (0, 1, 0)
    leases = client.get(f"/api/ip/leases?canvas_id={cid}").json()
    assert [(x["ip"], x["hostname"]) for x in leases] == [("10.0.0.7", "renamed"), ("10.0.0.8", "")]


def test_import_formats_and_errors(client: TestClient) -> None:
    cid = canvas(client)
    dns = "1796126400 aa:bb:cc:dd:ee:01 10.0.0.1 h *\n1796126400 zz 10.0.0.2 h *\n"
    res = do_import(client, cid, dns, "dnsmasq").json()
    assert res["created"] == 1 and res["errors"][0]["line"] == 2
    isc = 'lease 10.0.0.3 {\n  hardware ethernet aa:bb:cc:dd:ee:03;\n  client-hostname "x";\n}\n'
    assert do_import(client, cid, isc, "isc").json()["created"] == 1
    assert do_import(client, 9999, "", "csv").status_code == 404
    assert do_import(client, cid, "x" * (1024 * 1024 + 1)).status_code == 422
    assert client.post("/api/ip/leases/import", json={"canvas_id": cid}).status_code == 422


def test_leases_filter_and_delete(client: TestClient) -> None:
    cid = canvas(client)
    sid = subnet(client, cid).json()["id"]
    do_import(
        client, cid, csv_rows("10.0.0.7,aa:aa:aa:aa:aa:07,,", "172.16.0.9,aa:aa:aa:aa:aa:09,,")
    )
    assert len(client.get(f"/api/ip/leases?canvas_id={cid}").json()) == 2
    inside = client.get(f"/api/ip/leases?canvas_id={cid}&subnet_id={sid}").json()
    assert [x["ip"] for x in inside] == ["10.0.0.7"]
    other = canvas(client, "Other")
    assert client.get(f"/api/ip/leases?canvas_id={other}&subnet_id={sid}").status_code == 422
    assert client.delete(f"/api/ip/leases/{inside[0]['id']}").status_code == 204
    assert client.delete(f"/api/ip/leases/{inside[0]['id']}").status_code == 404
