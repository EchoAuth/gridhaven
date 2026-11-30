from dataclasses import dataclass

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from gridhaven.models import Page


@dataclass
class SearchHit:
    page_id: int
    slug: str
    title: str
    snippet: str


def _escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _fts_query(q: str) -> str:
    terms = ['"' + term.replace('"', '""') + '"' for term in q.split()]
    if terms:
        terms[-1] += "*"
    return " ".join(terms)


def search(session: Session, q: str, limit: int = 20) -> list[SearchHit]:
    q = q.strip()
    if not q:
        return []
    if session.get_bind().dialect.name == "sqlite":
        rows = session.execute(
            text(
                "SELECT p.id, p.slug, p.title, "
                "snippet(pages_fts, 1, '<mark>', '</mark>', '…', 12) AS snip "
                "FROM pages_fts JOIN pages p ON p.id = pages_fts.rowid "
                "WHERE pages_fts MATCH :m ORDER BY bm25(pages_fts), p.id LIMIT :n"
            ),
            {"m": _fts_query(q), "n": limit},
        )
        return [SearchHit(r.id, r.slug, r.title, r.snip or "") for r in rows]
    like = f"%{_escape_like(q)}%"
    stmt = (
        select(Page)
        .where(Page.title.ilike(like, escape="\\") | Page.body_md.ilike(like, escape="\\"))
        .order_by(Page.title)
        .limit(limit)
    )
    return [SearchHit(p.id, p.slug, p.title, "") for p in session.scalars(stmt)]
