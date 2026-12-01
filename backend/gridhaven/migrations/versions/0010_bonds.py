"""bonds (LAG groups of cables)

Revision ID: 0010
Revises: 0009
Create Date: 2026-12-01 20:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0010"
down_revision: str | None = "0009"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "bonds",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("canvas_id", sa.Integer(), nullable=False),
        sa.Column("a_node_id", sa.Integer(), nullable=False),
        sa.Column("b_node_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=40), nullable=False),
        sa.Column("mode", sa.String(length=16), nullable=False),
        sa.Column("link_id", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("a_node_id < b_node_id", name=op.f("ck_bonds_node_order")),
        sa.ForeignKeyConstraint(
            ["a_node_id"], ["nodes.id"], name=op.f("fk_bonds_a_node_id_nodes"), ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["b_node_id"], ["nodes.id"], name=op.f("fk_bonds_b_node_id_nodes"), ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["canvas_id"],
            ["canvases.id"],
            name=op.f("fk_bonds_canvas_id_canvases"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["link_id"], ["links.id"], name=op.f("fk_bonds_link_id_links"), ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_bonds")),
    )
    with op.batch_alter_table("cables") as batch:
        batch.add_column(sa.Column("bond_id", sa.Integer(), nullable=True))
        batch.create_foreign_key(
            op.f("fk_cables_bond_id_bonds"), "bonds", ["bond_id"], ["id"], ondelete="SET NULL"
        )


def downgrade() -> None:
    with op.batch_alter_table("cables") as batch:
        batch.drop_constraint(op.f("fk_cables_bond_id_bonds"), type_="foreignkey")
        batch.drop_column("bond_id")
    op.drop_table("bonds")
