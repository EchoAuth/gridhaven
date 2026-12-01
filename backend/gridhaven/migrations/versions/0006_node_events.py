"""node lifecycle events

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-01 12:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0006"
down_revision: str | None = "0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "node_events",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("canvas_id", sa.Integer(), nullable=False),
        sa.Column("node_id", sa.Integer(), nullable=True),
        sa.Column("node_label", sa.String(length=120), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("detail", sa.String(length=255), nullable=True),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["canvas_id"],
            ["canvases.id"],
            name=op.f("fk_node_events_canvas_id_canvases"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["node_id"],
            ["nodes.id"],
            name=op.f("fk_node_events_node_id_nodes"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_node_events")),
    )
    op.create_index(op.f("ix_node_events_canvas_id"), "node_events", ["canvas_id"])
    op.create_index(op.f("ix_node_events_at"), "node_events", ["at"])
    op.create_index("ix_node_events_canvas_id_at", "node_events", ["canvas_id", "at"])


def downgrade() -> None:
    op.drop_index("ix_node_events_canvas_id_at", table_name="node_events")
    op.drop_index(op.f("ix_node_events_at"), table_name="node_events")
    op.drop_index(op.f("ix_node_events_canvas_id"), table_name="node_events")
    op.drop_table("node_events")
