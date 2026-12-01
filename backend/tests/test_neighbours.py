import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session
from test_api_ports import canvas, node, setup

from gridhaven.models import Node
from gridhaven.neighbours import normalize_mac, resolve
from gridhaven.schemas import ObservationIn


@pytest.mark.parametrize(
    "raw",
    ["AA:BB:CC:DD:EE:FF", "aa-bb-cc-dd-ee-ff", "AABB.CCDD.EEFF", "aabbccddeeff"],
)
def test_normalize_mac_forms(raw: str) -> None:
    assert normalize_mac(raw) == "aa:bb:cc:dd:ee:ff"


@pytest.mark.parametrize("raw", ["", "aa:bb", "zz:bb:cc:dd:ee:ff", "aa:bb:cc:dd:ee:ff:00"])
def test_normalize_mac_invalid(raw: str) -> None:
    assert normalize_mac(raw) == ""


def _node(session: Session, client: TestClient, cid: int, label: str, **kw) -> Node:
    n = node(client, cid, label, **kw)
    return session.get(Node, n["id"])


def test_resolve_order_and_scope(client: TestClient) -> None:
    from gridhaven.db import SessionLocal, get_engine

    _, sw, _ = setup(client)
    cid = sw["canvas_id"]
    other = canvas(client, "Other")
    a = node(
        client, cid, "Alpha", hostname="alpha.lab.example", mac="aa:bb:cc:dd:ee:ff", ip="10.0.0.5"
    )
    b = node(client, cid, "Beta", ip="10.0.0.6")
    node(client, other, "Alien", mac="11:22:33:44:55:66")
    with SessionLocal(bind=get_engine()) as s:
        me = s.get(Node, sw["id"])
        item = ObservationIn(port="lan:1", chassis_id="AABB.CCDD.EEFF")
        assert resolve(s, me, item) == (a["id"], None)
        assert resolve(s, me, ObservationIn(port="lan:1", macs=["bad", "aa-bb-cc-dd-ee-ff"])) == (
            a["id"],
            None,
        )
        assert resolve(s, me, ObservationIn(port="lan:1", ip="10.0.0.6"))[0] == b["id"]
        assert resolve(s, me, ObservationIn(port="lan:1", name="ALPHA"))[0] == a["id"]
        assert resolve(s, me, ObservationIn(port="lan:1", name="beta"))[0] == b["id"]
        # other canvas never matches
        assert resolve(s, me, ObservationIn(port="lan:1", chassis_id="11:22:33:44:55:66")) == (
            None,
            None,
        )
        # self never matches
        assert resolve(s, me, ObservationIn(port="lan:1", name="sw")) == (None, None)
        assert resolve(s, me, ObservationIn(port="lan:1")) == (None, None)


def test_resolve_peer_port_key(client: TestClient) -> None:
    from gridhaven.db import SessionLocal, get_engine

    _, sw, peer = setup(client)
    with SessionLocal(bind=get_engine()) as s:
        me = s.get(Node, sw["id"])
        by_key = ObservationIn(port="lan:1", name="peer", port_id="lan:2")
        assert resolve(s, me, by_key) == (peer["id"], "lan:2")
        miss = ObservationIn(port="lan:1", name="peer", port_id="nope")
        assert resolve(s, me, miss) == (peer["id"], None)
