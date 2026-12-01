"""per-port observations for nodes

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-01 18:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0008"
down_revision: str | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "node_ports",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("node_id", sa.Integer(), nullable=False),
        sa.Column("group_id", sa.String(length=32), nullable=False),
        sa.Column("number", sa.Integer(), nullable=False),
        sa.Column(
            "source",
            sa.Enum(
                "manual",
                "lldp",
                "cdp",
                "snmp",
                "mac",
                "arp",
                name="portsource",
                native_enum=False,
                length=16,
            ),
            nullable=False,
        ),
        sa.Column(
            "state",
            sa.Enum(
                "up",
                "down",
                "disabled",
                "unknown",
                name="portstate",
                native_enum=False,
                length=16,
            ),
            nullable=False,
        ),
        sa.Column("speed_mbps", sa.Integer(), nullable=True),
        sa.Column("poe_watts", sa.Double(), nullable=True),
        sa.Column("vlan_id", sa.Integer(), nullable=True),
        sa.Column("tagged_vlans", sa.JSON(), nullable=False),
        sa.Column("description", sa.String(length=120), nullable=False),
        sa.Column("connected_node_id", sa.Integer(), nullable=True),
        sa.Column("connected_port_key", sa.String(length=48), nullable=True),
        sa.Column("mac", sa.String(length=32), nullable=False),
        sa.Column("observed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["connected_node_id"],
            ["nodes.id"],
            name=op.f("fk_node_ports_connected_node_id_nodes"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["node_id"],
            ["nodes.id"],
            name=op.f("fk_node_ports_node_id_nodes"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_node_ports")),
        sa.UniqueConstraint("node_id", "group_id", "number", "source", name="uq_node_ports_obs"),
    )
    op.create_index(op.f("ix_node_ports_node_id"), "node_ports", ["node_id"], unique=False)


def downgrade() -> None:
    op.drop_index(op.f("ix_node_ports_node_id"), table_name="node_ports")
    op.drop_table("node_ports")
