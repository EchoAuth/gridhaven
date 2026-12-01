"""floor plans and pins

Revision ID: 0017
Revises: 0016
Create Date: 2026-12-05 09:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0017"
down_revision: str | None = "0016"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "floor_plans",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("canvas_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=80), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("image_file", sa.String(length=80), nullable=True),
        sa.Column("image_mime", sa.String(length=40), nullable=True),
        sa.Column("image_width", sa.Integer(), nullable=True),
        sa.Column("image_height", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["canvas_id"],
            ["canvases.id"],
            name=op.f("fk_floor_plans_canvas_id_canvases"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_floor_plans")),
        sa.UniqueConstraint("canvas_id", "name", name=op.f("uq_floor_plans_canvas_id")),
    )
    op.create_table(
        "floor_pins",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("floor_plan_id", sa.Integer(), nullable=False),
        sa.Column("node_id", sa.Integer(), nullable=True),
        sa.Column("rack_id", sa.Integer(), nullable=True),
        sa.Column("x", sa.Float(), nullable=False),
        sa.Column("y", sa.Float(), nullable=False),
        sa.Column("label", sa.String(length=80), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "(node_id IS NULL) <> (rack_id IS NULL)",
            name=op.f("ck_floor_pins_one_target"),
        ),
        sa.CheckConstraint("x BETWEEN 0 AND 1", name=op.f("ck_floor_pins_x_range")),
        sa.CheckConstraint("y BETWEEN 0 AND 1", name=op.f("ck_floor_pins_y_range")),
        sa.ForeignKeyConstraint(
            ["floor_plan_id"],
            ["floor_plans.id"],
            name=op.f("fk_floor_pins_floor_plan_id_floor_plans"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["node_id"],
            ["nodes.id"],
            name=op.f("fk_floor_pins_node_id_nodes"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["rack_id"],
            ["racks.id"],
            name=op.f("fk_floor_pins_rack_id_racks"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_floor_pins")),
        sa.UniqueConstraint("floor_plan_id", "node_id", name=op.f("uq_floor_pins_plan_node")),
        sa.UniqueConstraint("floor_plan_id", "rack_id", name=op.f("uq_floor_pins_plan_rack")),
    )


def downgrade() -> None:
    op.drop_table("floor_pins")
    op.drop_table("floor_plans")
