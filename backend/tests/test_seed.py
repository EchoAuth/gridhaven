import pytest
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from gridhaven.cli import main
from gridhaven.config import get_settings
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
    assert counts["nodes"] == 10
    assert counts["links"] >= 10
    assert counts["checks"] == 3
    assert counts["pages"] == 2
    assert counts["page_revisions"] == 2

    assert seed_demo(session) is False
    assert _counts(session) == counts


def test_seed_content(session: Session) -> None:
    seed_demo(session)
    canvas = session.scalar(select(Canvas))
    assert canvas.name == "Home lab" and canvas.is_default
    assert {link.kind for link in canvas.links} == set(LinkKind)
    gw = session.scalar(select(Node).where(Node.label == "edge-gw"))
    assert gw.ip == "192.168.1.1"
    pve = session.scalar(select(Node).where(Node.label == "pve-01"))
    vms = session.scalars(select(Node.label).where(Node.parent_id == pve.id)).all()
    assert set(vms) == {"vm-docker", "vm-ha", "ct-pihole"}
    overview = session.scalar(select(Page).where(Page.title == "Network overview"))
    assert "[[pve-01]]" in overview.body_md
    device = session.scalar(select(Page).where(Page.node_id == pve.id))
    assert device is not None
    assert all(r.rev == 1 for p in (overview, device) for r in p.revisions)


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
