"""port-to-port cables

Revision ID: 0009
Revises: 0008
Create Date: 2026-12-01 19:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0009"
down_revision: str | None = "0008"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "cables",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("canvas_id", sa.Integer(), nullable=False),
        sa.Column("a_node_id", sa.Integer(), nullable=False),
        sa.Column("a_port_key", sa.String(length=48), nullable=False),
        sa.Column("a_side", sa.String(length=8), nullable=False),
        sa.Column("b_node_id", sa.Integer(), nullable=False),
        sa.Column("b_port_key", sa.String(length=48), nullable=False),
        sa.Column("b_side", sa.String(length=8), nullable=False),
        sa.Column("link_id", sa.Integer(), nullable=True),
        sa.Column("label", sa.String(length=120), nullable=False),
        sa.Column("color", sa.String(length=16), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["a_node_id"], ["nodes.id"], name=op.f("fk_cables_a_node_id_nodes"), ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["b_node_id"], ["nodes.id"], name=op.f("fk_cables_b_node_id_nodes"), ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["canvas_id"],
            ["canvases.id"],
            name=op.f("fk_cables_canvas_id_canvases"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["link_id"], ["links.id"], name=op.f("fk_cables_link_id_links"), ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_cables")),
        sa.UniqueConstraint("a_node_id", "a_port_key", "a_side", name="uq_cables_a_end"),
        sa.UniqueConstraint("b_node_id", "b_port_key", "b_side", name="uq_cables_b_end"),
    )


def downgrade() -> None:
    op.drop_table("cables")
