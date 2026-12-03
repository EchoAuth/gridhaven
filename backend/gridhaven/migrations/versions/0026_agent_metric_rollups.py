"""agent metric rollups

Revision ID: 0026
Revises: 0025
Create Date: 2026-12-14 09:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0026"
down_revision: str | None = "0025"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

STATS = ("cpu", "mem", "load1", "net_rx", "net_tx")


def upgrade() -> None:
    cols = [
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("agent_id", sa.Integer(), nullable=False),
        sa.Column("bucket_s", sa.Integer(), nullable=False),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("samples", sa.Integer(), nullable=False),
    ]
    for stat in STATS:
        cols.append(sa.Column(f"{stat}_avg", sa.Float(), nullable=True))
        cols.append(sa.Column(f"{stat}_max", sa.Float(), nullable=True))
    op.create_table(
        "agent_metric_rollups",
        *cols,
        sa.ForeignKeyConstraint(["agent_id"], ["agents.id"], ondelete="CASCADE"),
        sa.UniqueConstraint("agent_id", "bucket_s", "at", name="uq_agent_rollup"),
    )


def downgrade() -> None:
    op.drop_table("agent_metric_rollups")
