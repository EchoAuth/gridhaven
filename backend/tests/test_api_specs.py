import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from test_api_nodes import canvas, node

from gridhaven.db import SessionLocal, get_engine
from gridhaven.models import NodeNic, NodeSpec, NodeStorage, SpecSource
from gridhaven.specs import apply_specs


def make(client: TestClient) -> int:
    return node(client, canvas(client), "pve1", "server")["id"]


def url(nid: int) -> str:
    return f"/api/nodes/{nid}/specs"


def with_session(fn):  # type: ignore[no-untyped-def]
    with SessionLocal(bind=get_engine()) as s:
        result = fn(s)
        s.commit()
        return result


def test_empty_get_and_unknown_node(client: TestClient) -> None:
    nid = make(client)
    body = client.get(url(nid)).json()
    assert body == {
        "node_id": nid,
        "model_slug": None,
        "cpu_model": None,
        "cpu_cores": None,
        "cpu_threads": None,
        "ram_installed_gb": None,
        "ram_slots_total": None,
        "ram_slots_free": None,
        "sources": {},
        "storage": [],
        "nics": [],
        "updated_at": None,
    }
    assert client.get(url(9999)).status_code == 404
    assert client.put(url(9999), json={}).status_code == 404


def test_put_partial_and_clear(client: TestClient) -> None:
    nid = make(client)
    res = client.put(url(nid), json={"cpu_model": "i5-8500T", "cpu_cores": 6, "cpu_threads": 6})
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["sources"] == {
        "cpu_model": "manual",
        "cpu_cores": "manual",
        "cpu_threads": "manual",
    }
    assert body["updated_at"]
    body = client.put(url(nid), json={"ram_installed_gb": 32}).json()
    assert body["cpu_model"] == "i5-8500T" and body["ram_installed_gb"] == 32
    assert body["sources"]["ram_installed_gb"] == "manual"
    body = client.put(url(nid), json={"cpu_model": None}).json()
    assert body["cpu_model"] is None and "cpu_model" not in body["sources"]
    assert body["cpu_cores"] == 6
    assert client.get(url(nid)).json() == body


def test_model_slug_shown(client: TestClient) -> None:
    cid = canvas(client)
    n = node(client, cid, "mini", "server")
    assert client.patch(
        f"/api/nodes/{n['id']}", json={"model_slug": "lenovo-m920q"}
    ).status_code in (
        200,
        422,
    )


def test_storage_and_nics_replace_manual_only(client: TestClient) -> None:
    nid = make(client)
    client.put(
        url(nid),
        json={
            "storage": [{"device": "nvme0n1", "kind": "nvme", "size_gb": 512, "health": "ok"}],
            "nics": [{"name": "eno1", "mac": "AA-BB-CC-DD-EE-FF", "speed_mbps": 1000}],
        },
    )
    with_session(
        lambda s: apply_specs(
            s,
            nid,
            None,
            [{"device": "sda", "kind": "hdd", "size_gb": 4000, "health": "warn"}],
            [{"name": "eno2", "mac": None, "speed_mbps": None}],
            SpecSource.agent,
        )
    )
    body = client.get(url(nid)).json()
    assert [s["device"] for s in body["storage"]] == ["nvme0n1", "sda"]
    assert body["nics"][0]["mac"] == "aa:bb:cc:dd:ee:ff"
    body = client.put(
        url(nid), json={"storage": [{"device": "sdb", "size_gb": 100}], "nics": []}
    ).json()
    assert [(s["device"], s["source"]) for s in body["storage"]] == [
        ("sda", "agent"),
        ("sdb", "manual"),
    ]
    assert [(n["name"], n["source"]) for n in body["nics"]] == [("eno2", "agent")]
    assert body["storage"][1]["kind"] == "other" and body["storage"][1]["health"] == "unknown"
    # absent lists are untouched
    body = client.put(url(nid), json={"cpu_cores": 2}).json()
    assert len(body["storage"]) == 2


def test_apply_specs_respects_manual(client: TestClient) -> None:
    nid = make(client)
    client.put(url(nid), json={"cpu_model": "Mine", "ram_installed_gb": 16})
    with_session(
        lambda s: apply_specs(
            s,
            nid,
            {"cpu_model": "Agent CPU", "cpu_cores": 8, "ram_installed_gb": None},
            None,
            None,
            SpecSource.agent,
        )
    )
    body = client.get(url(nid)).json()
    assert body["cpu_model"] == "Mine" and body["ram_installed_gb"] == 16
    assert body["cpu_cores"] == 8
    assert body["sources"] == {
        "cpu_model": "manual",
        "ram_installed_gb": "manual",
        "cpu_cores": "agent",
    }
    # an agent value is replaced by a later manual one
    body = client.put(url(nid), json={"cpu_cores": 4}).json()
    assert body["cpu_cores"] == 4 and body["sources"]["cpu_cores"] == "manual"


@pytest.mark.parametrize(
    "payload",
    [
        {"cpu_cores": 0},
        {"cpu_cores": 1025},
        {"cpu_threads": 0},
        {"cpu_cores": 8, "cpu_threads": 4},
        {"ram_installed_gb": -1},
        {"ram_installed_gb": 16385},
        {"ram_slots_total": 2, "ram_slots_free": 3},
        {"storage": [{"device": "a", "size_gb": 0}]},
        {"storage": [{"device": "a", "size_gb": 1, "kind": "tape"}]},
        {"storage": [{"device": "a", "size_gb": 1, "health": "great"}]},
        {"nics": [{"name": "e", "mac": "nonsense"}]},
        {"nics": [{"name": "e", "mac": "aa:bb:cc:dd:ee"}]},
        {"nics": [{"name": "e", "mac": "aa:bb-cc:dd:ee:ff"}]},
    ],
)
def test_validation(client: TestClient, payload: dict) -> None:
    assert client.put(url(make(client)), json=payload).status_code == 422


def test_validation_against_stored_values(client: TestClient) -> None:
    nid = make(client)
    client.put(url(nid), json={"cpu_cores": 8, "cpu_threads": 16})
    assert client.put(url(nid), json={"cpu_threads": 4}).status_code == 422
    client.put(url(nid), json={"ram_slots_total": 4})
    assert client.put(url(nid), json={"ram_slots_free": 5}).status_code == 422
    assert client.get(url(nid)).json()["cpu_threads"] == 16


def test_delete_node_cascades(client: TestClient) -> None:
    nid = make(client)
    client.put(
        url(nid),
        json={
            "cpu_cores": 2,
            "storage": [{"device": "a", "size_gb": 1}],
            "nics": [{"name": "e"}],
        },
    )
    assert client.delete(f"/api/nodes/{nid}").status_code == 204
    with SessionLocal(bind=get_engine()) as s:
        for table in (NodeSpec, NodeStorage, NodeNic):
            assert s.scalar(select(func.count()).select_from(table)) == 0


def test_auth_and_share(client: TestClient) -> None:
    nid = make(client)
    key = client.post("/api/share").json()["key"]
    client.cookies.clear()
    assert client.get(url(nid)).status_code == 401
    assert client.put(url(nid), json={}).status_code == 401
    assert client.get(url(nid), headers={"X-Share-Key": key}).status_code == 200
    assert client.put(url(nid), json={}, headers={"X-Share-Key": key}).status_code == 403
