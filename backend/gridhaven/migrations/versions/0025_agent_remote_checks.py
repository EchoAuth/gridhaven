"""agent remote checks

Revision ID: 0025
Revises: 0024
Create Date: 2026-12-13 09:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0025"
down_revision: str | None = "0024"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("checks") as batch:
        batch.add_column(
            sa.Column("source", sa.String(length=8), nullable=False, server_default="server")
        )
        batch.add_column(sa.Column("remote_key", sa.String(length=300), nullable=True))
        batch.create_index("uq_checks_node_remote_key", ["node_id", "remote_key"], unique=True)


def downgrade() -> None:
    with op.batch_alter_table("checks") as batch:
        batch.drop_index("uq_checks_node_remote_key")
        batch.drop_column("remote_key")
        batch.drop_column("source")
