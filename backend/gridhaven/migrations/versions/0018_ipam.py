"""vlans, subnets and ip leases

Revision ID: 0018
Revises: 0017
Create Date: 2026-12-06 09:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0018"
down_revision: str | None = "0017"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _canvas_fk(table: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        ["canvas_id"],
        ["canvases.id"],
        name=op.f(f"fk_{table}_canvas_id_canvases"),
        ondelete="CASCADE",
    )


def upgrade() -> None:
    op.create_table(
        "vlans",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("canvas_id", sa.Integer(), nullable=False),
        sa.Column("vid", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=80), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("vid BETWEEN 1 AND 4094", name=op.f("ck_vlans_vid_range")),
        _canvas_fk("vlans"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_vlans")),
        sa.UniqueConstraint("canvas_id", "vid", name=op.f("uq_vlans_canvas_id")),
    )
    op.create_table(
        "subnets",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("canvas_id", sa.Integer(), nullable=False),
        sa.Column("cidr", sa.String(length=64), nullable=False),
        sa.Column("name", sa.String(length=80), nullable=False),
        sa.Column("vlan_id", sa.Integer(), nullable=True),
        sa.Column("gateway", sa.String(length=64), nullable=False),
        sa.Column("dhcp_start", sa.String(length=64), nullable=False),
        sa.Column("dhcp_end", sa.String(length=64), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        _canvas_fk("subnets"),
        sa.ForeignKeyConstraint(
            ["vlan_id"],
            ["vlans.id"],
            name=op.f("fk_subnets_vlan_id_vlans"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_subnets")),
        sa.UniqueConstraint("canvas_id", "cidr", name=op.f("uq_subnets_canvas_id")),
    )
    op.create_table(
        "ip_leases",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("canvas_id", sa.Integer(), nullable=False),
        sa.Column("ip", sa.String(length=64), nullable=False),
        sa.Column("mac", sa.String(length=32), nullable=False),
        sa.Column("hostname", sa.String(length=255), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("source", sa.String(length=16), nullable=False),
        sa.Column("imported_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        _canvas_fk("ip_leases"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_ip_leases")),
        sa.UniqueConstraint("canvas_id", "ip", "mac", name=op.f("uq_ip_leases_canvas_id")),
    )


def downgrade() -> None:
    op.drop_table("ip_leases")
    op.drop_table("subnets")
    op.drop_table("vlans")
