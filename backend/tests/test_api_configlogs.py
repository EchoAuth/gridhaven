from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from gridhaven.api import configlogs
from gridhaven.config import get_settings

NOW = datetime(2026, 6, 1, 12, 0, tzinfo=UTC)


@pytest.fixture(autouse=True)
def frozen(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(configlogs, "_now", lambda: NOW)


def canvas(client: TestClient, name: str = "Lab") -> int:
    return client.post("/api/canvases", json={"name": name}).json()["id"]


def node(client: TestClient, cid: int, label: str) -> int:
    body = {"type": "server", "label": label}
    return client.post(f"/api/canvases/{cid}/nodes", json=body).json()["id"]


def snap(client: TestClient, nid: int, content: str, name: str = "running", **kw):
    return client.post(f"/api/nodes/{nid}/configs", json={"name": name, "content": content} | kw)


def lines(n: int, **kw) -> list[dict]:
    return [
        {"message": f"line {i}", "ts": (NOW - timedelta(minutes=n - i)).isoformat()} | kw
        for i in range(n)
    ]


def test_requires_session(anon_client: TestClient) -> None:
    gets = ("/api/configs", "/api/configs/1", "/api/configs/diff?a=1&b=2", "/api/logs")
    for path in gets:
        assert anon_client.get(path).status_code == 401
    assert anon_client.post("/api/nodes/1/configs", json={}).status_code == 401
    assert anon_client.post("/api/nodes/1/configs/upload").status_code == 401
    assert anon_client.patch("/api/configs/1", json={}).status_code == 401
    assert anon_client.delete("/api/configs/1").status_code == 401
    assert anon_client.post("/api/nodes/1/logs", json={}).status_code == 401
    assert anon_client.post("/api/nodes/1/logs/raw", content="x").status_code == 401
    assert anon_client.delete("/api/nodes/1/logs").status_code == 401


def test_dedupe_and_diff(client: TestClient) -> None:
    nid = node(client, canvas(client), "gw")
    first = snap(client, nid, "a\nb\nc\n")
    assert first.status_code == 201 and first.json()["created"] is True
    again = snap(client, nid, "a\nb\nc\n")
    assert again.status_code == 200 and again.json()["created"] is False
    assert again.json()["snapshot"]["id"] == first.json()["snapshot"]["id"]
    assert len(client.get("/api/configs").json()) == 1
    other = snap(client, nid, "a\nb\nc\n", name="startup")
    assert other.status_code == 201
    changed = snap(client, nid, "a\nX\nc\n")
    assert changed.status_code == 201
    a, b = first.json()["snapshot"]["id"], changed.json()["snapshot"]["id"]
    d = client.get(f"/api/configs/diff?a={a}&b={b}").json()
    assert (d["added"], d["removed"], d["identical"]) == (1, 1, False)
    assert "-b" in d["diff"] and "+X" in d["diff"]
    assert d["a"]["id"] == a and "content" not in d["a"]
    same = client.get(f"/api/configs/diff?a={a}&b={a}").json()
    assert same["identical"] is True and same["diff"] == ""
    assert client.get(f"/api/configs/diff?a={a}&b=999").status_code == 404
    # A revert to older content is new again, because only the newest is compared.
    assert snap(client, nid, "a\nb\nc\n").status_code == 201


def test_diff_across_nodes(client: TestClient) -> None:
    cid = canvas(client)
    n1, n2 = node(client, cid, "a"), node(client, cid, "b")
    s1 = snap(client, n1, "x\n").json()["snapshot"]["id"]
    s2 = snap(client, n2, "y\n").json()["snapshot"]["id"]
    d = client.get(f"/api/configs/diff?a={s1}&b={s2}").json()
    assert d["a"]["node_label"] == "a" and d["b"]["node_label"] == "b"
    assert (d["added"], d["removed"]) == (1, 1)


def test_list_get_patch_delete(client: TestClient) -> None:
    c1, c2 = canvas(client, "one"), canvas(client, "two")
    n1, n2 = node(client, c1, "gw"), node(client, c2, "sw")
    first = snap(client, n1, "one\n", notes="n").json()["snapshot"]
    snap(client, n1, "two\n", name="startup")
    snap(client, n2, "three\n")
    assert len(client.get("/api/configs").json()) == 3
    assert len(client.get(f"/api/configs?canvas_id={c1}").json()) == 2
    assert len(client.get(f"/api/configs?node_id={n2}").json()) == 1
    rows = client.get(f"/api/configs?node_id={n1}&name=startup").json()
    assert [r["name"] for r in rows] == ["startup"]
    assert rows[0]["node_label"] == "gw" and "content" not in rows[0]
    detail = client.get(f"/api/configs/{first['id']}").json()
    assert detail["content"] == "one\n" and detail["size_bytes"] == 4
    assert client.get("/api/configs/999").status_code == 404
    res = client.patch(f"/api/configs/{first['id']}", json={"notes": "kept", "name": "base"})
    assert res.json()["notes"] == "kept" and res.json()["name"] == "base"
    assert client.patch(f"/api/configs/{first['id']}", json={"name": None}).status_code == 422
    assert client.patch(f"/api/configs/{first['id']}", json={"name": ""}).status_code == 422
    assert client.delete(f"/api/configs/{first['id']}").status_code == 204
    assert client.delete(f"/api/configs/{first['id']}").status_code == 404


def test_size_and_nul(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    nid = node(client, canvas(client), "gw")
    monkeypatch.setenv("GRIDHAVEN_CONFIG_MAX_BYTES", "10")
    get_settings.cache_clear()
    assert snap(client, nid, "x" * 11).status_code == 413
    assert snap(client, nid, "x" * 10).status_code == 201
    assert snap(client, nid, "a\x00b").status_code == 422
    assert snap(client, 999, "x").status_code == 404
    files = {"file": ("c.txt", b"y" * 11)}
    assert client.post(f"/api/nodes/{nid}/configs/upload", files=files).status_code == 413


def test_upload(client: TestClient) -> None:
    nid = node(client, canvas(client), "gw")
    url = f"/api/nodes/{nid}/configs/upload"
    res = client.post(
        url, files={"file": ("c.conf", "héllo\nworld\n".encode())}, data={"name": "nginx"}
    )
    assert res.status_code == 201
    assert res.json()["snapshot"]["name"] == "nginx"
    got = client.get(f"/api/configs/{res.json()['snapshot']['id']}").json()
    assert got["content"] == "héllo\nworld\n"
    again = client.post(
        url, files={"file": ("c.conf", "héllo\nworld\n".encode())}, data={"name": "nginx"}
    )
    assert again.status_code == 200 and again.json()["created"] is False
    assert (
        client.post(url, files={"file": ("c", b"\xff\xfe")}, data={"name": "x"}).status_code == 422
    )
    assert client.post(url, files={"file": ("c", b"a\x00")}, data={"name": "x"}).status_code == 422
    assert client.post(url, data={"name": "x"}).status_code == 422
    assert (
        client.post("/api/nodes/999/configs/upload", files={"file": ("c", b"a")}).status_code == 404
    )


def test_ingest_defaults_and_validation(client: TestClient) -> None:
    nid = node(client, canvas(client), "nas")
    url = f"/api/nodes/{nid}/logs"
    res = client.post(url, json={"source": "Agent", "entries": [{"message": "  hi  "}]})
    assert res.json() == {"accepted": 1, "pruned": 0}
    row = client.get("/api/logs").json()[0]
    assert row["message"] == "hi" and row["severity"] == 6 and row["source"] == "agent"
    assert row["ts"].startswith("2026-06-01T12:00:00") and row["node_label"] == "nas"
    bad = [{"message": "  "}], [{"message": "x", "severity": 8}], [{"message": "x", "severity": -1}]
    for entries in bad:
        assert client.post(url, json={"source": "a", "entries": entries}).status_code == 422
    assert client.post(url, json={"source": "manual", "entries": []}).status_code == 422
    too_many = [{"message": "x"}] * 2001
    assert client.post(url, json={"source": "a", "entries": too_many}).status_code == 422
    assert (
        client.post("/api/nodes/999/logs", json={"source": "a", "entries": []}).status_code == 404
    )


def test_row_cap_prunes_oldest(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    nid = node(client, canvas(client), "nas")
    other = node(client, canvas(client, "b"), "sw")
    monkeypatch.setenv("GRIDHAVEN_LOG_MAX_ROWS_PER_NODE", "25")
    get_settings.cache_clear()
    client.post(f"/api/nodes/{other}/logs", json={"source": "a", "entries": lines(3)})
    res = client.post(f"/api/nodes/{nid}/logs", json={"source": "a", "entries": lines(30)})
    assert res.json() == {"accepted": 30, "pruned": 5}
    msgs = {r["message"] for r in client.get(f"/api/logs?node_id={nid}&limit=1000").json()}
    assert len(msgs) == 25 and "line 0" not in msgs and "line 4" not in msgs and "line 5" in msgs
    assert len(client.get(f"/api/logs?node_id={other}").json()) == 3


def test_retention_age(client: TestClient) -> None:
    nid = node(client, canvas(client), "nas")
    old = (NOW - timedelta(days=31)).isoformat()
    fresh = (NOW - timedelta(days=29)).isoformat()
    entries = [{"message": "old", "ts": old}, {"message": "fresh", "ts": fresh}]
    res = client.post(f"/api/nodes/{nid}/logs", json={"source": "a", "entries": entries})
    assert res.json() == {"accepted": 2, "pruned": 1}
    assert [r["message"] for r in client.get("/api/logs").json()] == ["fresh"]


def test_raw_syslog(client: TestClient) -> None:
    nid = node(client, canvas(client), "nas")
    body = "<34>May 30 22:14:15 mymachine su: 'su root' failed\n\nnot syslog at all\n"
    res = client.post(
        f"/api/nodes/{nid}/logs/raw", content=body, headers={"content-type": "text/plain"}
    )
    assert res.json() == {"accepted": 2, "pruned": 0}
    rows = {r["message"]: r for r in client.get("/api/logs").json()}
    su = rows["'su root' failed"]
    assert (su["facility"], su["severity"], su["host"], su["app"]) == ("auth", 2, "mymachine", "su")
    assert su["source"] == "syslog"
    assert rows["not syslog at all"]["severity"] == 6
    many = "\n".join("x" for _ in range(2001))
    assert client.post(f"/api/nodes/{nid}/logs/raw", content=many).status_code == 422
    assert client.post("/api/nodes/999/logs/raw", content="x").status_code == 404


def test_filters_and_paging(client: TestClient) -> None:
    c1, c2 = canvas(client, "one"), canvas(client, "two")
    n1, n2 = node(client, c1, "nas"), node(client, c2, "sw")
    batch = [
        {"message": "Disk FAILED", "severity": 2, "app": "smartd"},
        {"message": "all good", "severity": 6, "app": "sshd"},
        {"message": "disk warm", "severity": 4, "app": "smartd"},
        {"message": "100%_done", "severity": 6, "app": "cron"},
    ]
    client.post(f"/api/nodes/{n1}/logs", json={"source": "a", "entries": batch})
    client.post(f"/api/nodes/{n2}/logs", json={"source": "a", "entries": [{"message": "other"}]})

    def msgs(qs: str) -> list[str]:
        return [r["message"] for r in client.get(f"/api/logs?{qs}").json()]

    assert msgs(f"node_id={n1}") == ["100%_done", "disk warm", "all good", "Disk FAILED"]
    assert msgs(f"canvas_id={c2}") == ["other"]
    assert msgs(f"node_id={n1}&severity_max=3") == ["Disk FAILED"]
    assert msgs(f"node_id={n1}&severity_max=4") == ["disk warm", "Disk FAILED"]
    assert msgs("q=DISK") == ["disk warm", "Disk FAILED"]
    assert msgs("q=%25_") == ["100%_done"]
    assert msgs("app=sshd") == ["all good"]
    assert msgs(f"node_id={n1}&limit=2") == ["100%_done", "disk warm"]
    ids = [r["id"] for r in client.get(f"/api/logs?node_id={n1}").json()]
    assert msgs(f"node_id={n1}&before_id={ids[1]}&limit=1") == ["all good"]
    assert msgs(f"node_id={n1}&before_id={ids[-1]}") == []
    assert msgs(f"since={(NOW + timedelta(hours=1)).isoformat().replace('+', '%2B')}") == []
    assert client.get("/api/logs?severity_max=8").status_code == 422
    assert client.get("/api/logs?severity_max=-1").status_code == 422
    assert client.get("/api/logs?limit=1001").status_code == 422
    assert client.get("/api/logs?limit=0").status_code == 422


def test_clear_logs_and_cascade(client: TestClient) -> None:
    nid = node(client, canvas(client), "nas")
    client.post(f"/api/nodes/{nid}/logs", json={"source": "a", "entries": lines(3)})
    snap(client, nid, "x")
    assert client.delete(f"/api/nodes/{nid}/logs").status_code == 204
    assert client.get("/api/logs").json() == []
    assert client.delete("/api/nodes/999/logs").status_code == 404
    client.post(f"/api/nodes/{nid}/logs", json={"source": "a", "entries": lines(2)})
    assert client.delete(f"/api/nodes/{nid}").status_code == 204
    assert client.get("/api/logs").json() == []
    assert client.get("/api/configs").json() == []
