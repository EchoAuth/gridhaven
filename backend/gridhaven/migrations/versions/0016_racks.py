"""racks and rack units

Revision ID: 0016
Revises: 0015
Create Date: 2026-12-04 09:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0016"
down_revision: str | None = "0015"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "racks",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("canvas_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=80), nullable=False),
        sa.Column("location", sa.String(length=120), nullable=False),
        sa.Column("height_u", sa.Integer(), nullable=False),
        sa.Column("power_budget_w", sa.Float(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("height_u BETWEEN 1 AND 60", name=op.f("ck_racks_height_range")),
        sa.ForeignKeyConstraint(
            ["canvas_id"],
            ["canvases.id"],
            name=op.f("fk_racks_canvas_id_canvases"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_racks")),
        sa.UniqueConstraint("canvas_id", "name", name=op.f("uq_racks_canvas_id")),
    )
    op.create_table(
        "rack_units",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("rack_id", sa.Integer(), nullable=False),
        sa.Column("node_id", sa.Integer(), nullable=False),
        sa.Column("position_u", sa.Integer(), nullable=False),
        sa.Column("height_u", sa.Integer(), nullable=False),
        sa.Column("face", sa.String(length=8), nullable=False),
        sa.Column("power_draw_w", sa.Float(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("position_u >= 1", name=op.f("ck_rack_units_position_min")),
        sa.CheckConstraint("height_u BETWEEN 1 AND 10", name=op.f("ck_rack_units_height_range")),
        sa.ForeignKeyConstraint(
            ["rack_id"],
            ["racks.id"],
            name=op.f("fk_rack_units_rack_id_racks"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["node_id"],
            ["nodes.id"],
            name=op.f("fk_rack_units_node_id_nodes"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_rack_units")),
        sa.UniqueConstraint("node_id", name=op.f("uq_rack_units_node_id")),
    )


def downgrade() -> None:
    op.drop_table("rack_units")
    op.drop_table("racks")
