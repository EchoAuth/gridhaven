import pytest
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from gridhaven.models import (
    Canvas,
    Check,
    CheckKind,
    Link,
    Node,
    NodeType,
    Page,
    PageRevision,
    Zone,
)


def _canvas_with_nodes(session: Session) -> tuple[Canvas, Node, Node]:
    canvas = Canvas(name="c")
    session.add(canvas)
    session.flush()
    a = Node(canvas_id=canvas.id, type=NodeType.server, label="a")
    b = Node(canvas_id=canvas.id, type=NodeType.switch, label="b")
    session.add_all([a, b])
    session.flush()
    return canvas, a, b


def _count(session: Session, table: str) -> int:
    return session.execute(text(f"SELECT count(*) FROM {table}")).scalar_one()


def test_foreign_keys_enforced(session: Session) -> None:
    assert session.execute(text("PRAGMA foreign_keys")).scalar_one() == 1
    session.add(Node(canvas_id=999, type=NodeType.vm, label="orphan"))
    with pytest.raises(IntegrityError):
        session.flush()


def test_canvas_delete_cascades(session: Session) -> None:
    canvas, a, b = _canvas_with_nodes(session)
    session.add(Zone(canvas_id=canvas.id, name="z"))
    session.add(Link(canvas_id=canvas.id, source_id=a.id, target_id=b.id))
    session.commit()

    session.delete(session.get(Canvas, canvas.id))
    session.commit()
    for table in ("zones", "nodes", "links"):
        assert _count(session, table) == 0


def test_node_delete_cascades_links_and_checks(session: Session) -> None:
    _, a, b = _canvas_with_nodes(session)
    session.add(Link(canvas_id=a.canvas_id, source_id=a.id, target_id=b.id))
    session.add(Check(node_id=a.id, kind=CheckKind.icmp, target="10.0.0.1"))
    session.commit()

    session.delete(session.get(Node, a.id))
    session.commit()
    assert _count(session, "links") == 0
    assert _count(session, "checks") == 0
    assert _count(session, "nodes") == 1


def test_self_link_rejected(session: Session) -> None:
    canvas, a, _ = _canvas_with_nodes(session)
    session.add(Link(canvas_id=canvas.id, source_id=a.id, target_id=a.id))
    with pytest.raises(IntegrityError):
        session.flush()


def test_check_interval_minimum(session: Session) -> None:
    _, a, _ = _canvas_with_nodes(session)
    session.add(Check(node_id=a.id, kind=CheckKind.icmp, target="x", interval_s=5))
    with pytest.raises(IntegrityError):
        session.flush()


def test_canvas_name_unique_and_nonempty(session: Session) -> None:
    session.add(Canvas(name="dup"))
    session.commit()
    session.add(Canvas(name="dup"))
    with pytest.raises(IntegrityError):
        session.flush()
    session.rollback()
    session.add(Canvas(name=""))
    with pytest.raises(IntegrityError):
        session.flush()


def test_defaults_and_timestamps(session: Session) -> None:
    canvas, a, _ = _canvas_with_nodes(session)
    check = Check(node_id=a.id, kind=CheckKind.tcp, target="x", port=22)
    session.add(check)
    session.commit()
    assert canvas.created_at.tzinfo is not None
    assert (check.interval_s, check.timeout_s, check.last_state.value) == (60, 5, "unknown")
    assert canvas.viewport_json == {"x": 0, "y": 0, "zoom": 1}


def test_page_revision_unique_and_node_page_unique(session: Session) -> None:
    _, a, _ = _canvas_with_nodes(session)
    page = Page(slug="p", title="P", node_id=a.id)
    page.revisions.append(PageRevision(rev=1, title="P"))
    session.add(page)
    session.commit()

    session.add(PageRevision(page_id=page.id, rev=1, title="dup"))
    with pytest.raises(IntegrityError):
        session.flush()
    session.rollback()

    session.add(Page(slug="q", title="Q", node_id=a.id))
    with pytest.raises(IntegrityError):
        session.flush()
    session.rollback()

    # Deleting the node keeps the page (set null); deleting the page drops revisions.
    session.delete(session.get(Node, a.id))
    session.commit()
    assert session.scalar(select(Page.node_id).where(Page.slug == "p")) is None
    session.delete(session.get(Page, page.id))
    session.commit()
    assert _count(session, "page_revisions") == 0
