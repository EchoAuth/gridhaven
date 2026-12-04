from fastapi.testclient import TestClient
from test_agent_extras import post
from test_agents import _reset_limits, app_session, auth, enrolled, report_body  # noqa: F401

HW = {
    "cpu_model": "Intel(R) Core(TM) i5-8500",
    "cpu_cores": 4,
    "cpu_threads": 8,
    "ram_installed_gb": 15.5,
    "storage": [{"device": "nvme0n1", "kind": "nvme", "size_gb": 512.1}],
    "nics": [{"name": "eth0", "mac": "aa:bb:cc:dd:ee:01", "speed_mbps": 1000}],
}


def specs(client: TestClient, nid: int) -> dict:
    return client.get(f"/api/nodes/{nid}/specs").json()


def test_report_creates_agent_specs(client: TestClient) -> None:
    token, out = enrolled(client)
    assert post(client, token, hardware=HW).status_code == 202
    body = specs(client, out["node_id"])
    assert body["cpu_cores"] == 4 and body["cpu_threads"] == 8 and body["ram_installed_gb"] == 15.5
    assert set(body["sources"].values()) == {"agent"}
    assert [s["source"] for s in body["storage"]] == ["agent"]
    assert body["nics"][0]["source"] == "agent" and body["nics"][0]["speed_mbps"] == 1000


def test_second_report_replaces_agent_rows_only(client: TestClient) -> None:
    token, out = enrolled(client)
    nid = out["node_id"]
    post(client, token, hardware=HW)
    res = client.put(
        f"/api/nodes/{nid}/specs",
        json={"cpu_model": "Hand typed", "storage": [{"device": "usb", "size_gb": 64}]},
    )
    assert res.status_code == 200, res.text
    other = {**HW, "storage": [{"device": "sda", "kind": "hdd", "size_gb": 4000}]}
    post(client, token, hardware=other)
    body = specs(client, nid)
    assert body["cpu_model"] == "Hand typed"
    assert body["sources"]["cpu_model"] == "manual"
    assert body["cpu_cores"] == 4
    devices = {(s["device"], s["source"]) for s in body["storage"]}
    assert devices == {("usb", "manual"), ("sda", "agent")}


def test_threads_below_cores_stores_neither(client: TestClient) -> None:
    token, out = enrolled(client)
    res = post(client, token, hardware={**HW, "cpu_cores": 8, "cpu_threads": 4})
    assert res.status_code == 202
    body = specs(client, out["node_id"])
    assert body["cpu_cores"] is None and body["cpu_threads"] is None
    assert body["cpu_model"] == HW["cpu_model"]


def test_report_without_hardware_leaves_specs(client: TestClient) -> None:
    token, out = enrolled(client)
    post(client, token, hardware=HW)
    before = specs(client, out["node_id"])
    post(client, token)
    assert specs(client, out["node_id"]) == before


def test_hardware_totals_include_agent_values(client: TestClient) -> None:
    token, out = enrolled(client)
    post(client, token, hardware=HW)
    totals = client.get("/api/hardware").json()["totals"]
    assert totals["cores"] == 4
    assert totals["ram_gb"] == 15.5
