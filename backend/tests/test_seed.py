import pytest
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from gridhaven.cli import main
from gridhaven.config import get_settings
from gridhaven.docs.links import extract_links
from gridhaven.models import Canvas, Check, Link, LinkKind, Node, Page, PageRevision, Zone
from gridhaven.seed import seed_demo


def _counts(session: Session) -> dict[str, int]:
    return {
        m.__tablename__: session.scalar(select(func.count()).select_from(m))
        for m in (Canvas, Zone, Node, Link, Check, Page, PageRevision)
    }


def test_seed_demo_counts_and_idempotence(session: Session) -> None:
    assert seed_demo(session) is True
    counts = _counts(session)
    assert counts["canvases"] == 1
    assert counts["zones"] == 3
    assert counts["nodes"] == 11
    assert counts["links"] >= 10
    assert counts["checks"] == 6
    assert counts["pages"] == 3
    assert counts["page_revisions"] == 3

    assert seed_demo(session) is False
    assert _counts(session) == counts


def test_seed_content(session: Session) -> None:
    seed_demo(session)
    canvas = session.scalar(select(Canvas))
    assert canvas.name == "Home lab" and canvas.is_default
    assert {link.kind for link in canvas.links} == set(LinkKind)
    gw = session.scalar(select(Node).where(Node.label == "edge-gw"))
    assert gw.ip == "192.168.1.1"
    slugs = {
        n.label: n.model_slug
        for n in session.scalars(select(Node).where(Node.model_slug.is_not(None)))
    }
    assert slugs == {
        "edge-gw": "ubiquiti-udm-pro",
        "core-sw": "mikrotik-crs326-24g-2s",
        "ap-hall": "ubiquiti-u6-lite",
        "nas-01": "synology-ds920",
        "patch-01": "generic-patch-24",
        "pve-01": "generic-1u-server",
    }
    pve = session.scalar(select(Node).where(Node.label == "pve-01"))
    vms = session.scalars(select(Node.label).where(Node.parent_id == pve.id)).all()
    assert set(vms) == {"vm-docker", "vm-ha", "ct-pihole"}
    overview = session.scalar(select(Page).where(Page.title == "Network overview"))
    assert "[[pve-01]]" in overview.body_md
    device = session.scalar(select(Page).where(Page.node_id == pve.id))
    assert device is not None
    assert all(r.rev == 1 for p in (overview, device) for r in p.revisions)


def test_seed_wiki_links_resolve(session: Session) -> None:
    seed_demo(session)
    pages = session.scalars(select(Page)).all()
    slugs = {p.slug for p in pages}
    assert len(pages) == 3
    for p in pages:
        links = extract_links(p.body_md)
        assert links and set(links) <= slugs, p.slug
    backlinks = [
        p.slug for p in pages if p.slug != "pve-01" and "pve-01" in extract_links(p.body_md)
    ]
    assert len(backlinks) >= 2


def test_seed_checks_distinct_nodes(session: Session) -> None:
    seed_demo(session)
    node_ids = session.scalars(select(Check.node_id)).all()
    assert len(node_ids) == 6 and len(set(node_ids)) == 6


def test_cli_migrate_and_seed(capsys: pytest.CaptureFixture[str]) -> None:
    assert main(["migrate"]) == 0
    assert main(["seed-demo"]) == 0
    assert "Seeded" in capsys.readouterr().out
    assert main(["seed-demo"]) == 0
    assert "nothing seeded" in capsys.readouterr().out

    from gridhaven.db import SessionLocal, get_engine

    with SessionLocal(bind=get_engine(get_settings().db_url)) as s:
        assert s.execute(text("SELECT count(*) FROM canvases")).scalar_one() == 1


def test_cli_requires_subcommand() -> None:
    with pytest.raises(SystemExit) as exc:
        main([])
    assert exc.value.code == 2


def test_seed_demo_is_unarranged(session: Session) -> None:
    seed_demo(session)
    canvas = session.scalar(select(Canvas))
    assert canvas.layout_saved is False
    assert all(n.x == 0 and n.y == 0 for n in canvas.nodes)
    assert all(z.width == 0 and z.height == 0 for z in session.scalars(select(Zone)))


def test_seed_demo_layout_is_readable(client) -> None:  # type: ignore[no-untyped-def]
    from gridhaven.db import SessionLocal, get_engine

    with SessionLocal(bind=get_engine(get_settings().db_url)) as s:
        seed_demo(s)
        cid = s.scalar(select(Canvas.id))
    res = client.get(f"/api/canvases/{cid}/layout")
    assert res.status_code == 200
    assert all(z["width"] == 0 and z["height"] == 0 for z in res.json()["zones"])
    assert client.get(f"/api/canvases/{cid}/layout/export").status_code == 200


def test_seed_cables(session: Session) -> None:
    from gridhaven.models import Cable

    seed_demo(session)
    cables = session.scalars(select(Cable)).all()
    assert len(cables) >= 3
    assert any(c.a_side == "rear" or c.b_side == "rear" for c in cables)
    seed_demo(session)
    assert len(session.scalars(select(Cable)).all()) == len(cables)


def test_seed_demo_health_items(client) -> None:  # type: ignore[no-untyped-def]
    from sqlalchemy.orm import Session as S

    from gridhaven.db import SessionLocal, get_engine
    from gridhaven.models import HealthItem

    with SessionLocal(bind=get_engine()) as s:
        assert isinstance(s, S)
        assert seed_demo(s)
    groups = client.get("/api/health-items/summary").json()
    items = [i for g in groups for i in g["items"]]
    assert len(groups) == 3 and len(items) == 10
    assert {i["kind"] for i in items} == {"cert", "pool", "psu", "sensor", "disk", "container"}
    assert {"ok", "warn", "degraded"} <= {i["state"] for i in items}
    problems = client.get("/api/health-items/summary?problems=1").json()
    assert {i["state"] for g in problems for i in g["items"]} == {"warn", "degraded"}
    assert HealthItem  # model exported
