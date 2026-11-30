"""full-text search over pages

Revision ID: 0003
Revises: 0002
Create Date: 2026-11-30 13:00:00
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0003"
down_revision: str | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _is_sqlite() -> bool:
    return op.get_bind().dialect.name == "sqlite"


def upgrade() -> None:
    if not _is_sqlite():
        return
    op.execute(
        "CREATE VIRTUAL TABLE pages_fts USING fts5(title, body_md, content='pages', "
        "content_rowid='id', tokenize='unicode61 remove_diacritics 2')"
    )
    op.execute(
        "CREATE TRIGGER pages_fts_ai AFTER INSERT ON pages BEGIN "
        "INSERT INTO pages_fts(rowid, title, body_md) VALUES (new.id, new.title, new.body_md); "
        "END"
    )
    op.execute(
        "CREATE TRIGGER pages_fts_ad AFTER DELETE ON pages BEGIN "
        "INSERT INTO pages_fts(pages_fts, rowid, title, body_md) "
        "VALUES ('delete', old.id, old.title, old.body_md); "
        "END"
    )
    op.execute(
        "CREATE TRIGGER pages_fts_au AFTER UPDATE ON pages BEGIN "
        "INSERT INTO pages_fts(pages_fts, rowid, title, body_md) "
        "VALUES ('delete', old.id, old.title, old.body_md); "
        "INSERT INTO pages_fts(rowid, title, body_md) VALUES (new.id, new.title, new.body_md); "
        "END"
    )
    op.execute("INSERT INTO pages_fts(pages_fts) VALUES('rebuild')")


def downgrade() -> None:
    if not _is_sqlite():
        return
    for trigger in ("pages_fts_ai", "pages_fts_ad", "pages_fts_au"):
        op.execute(f"DROP TRIGGER IF EXISTS {trigger}")
    op.execute("DROP TABLE IF EXISTS pages_fts")
