"""config snapshots and log entries

Revision ID: 0021
Revises: 0020
Create Date: 2026-12-09 09:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0021"
down_revision: str | None = "0020"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _node_fk(table: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        ["node_id"],
        ["nodes.id"],
        name=op.f(f"fk_{table}_node_id_nodes"),
        ondelete="CASCADE",
    )


def upgrade() -> None:
    op.create_table(
        "config_snapshots",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("node_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=128), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("sha256", sa.String(length=64), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("source", sa.String(length=32), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        _node_fk("config_snapshots"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_config_snapshots")),
    )
    op.create_index(op.f("ix_config_snapshots_node_id"), "config_snapshots", ["node_id"])
    op.create_index(
        "ix_config_snapshots_node_name_created",
        "config_snapshots",
        ["node_id", "name", "created_at"],
    )
    op.create_table(
        "log_entries",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("node_id", sa.Integer(), nullable=False),
        sa.Column("ts", sa.DateTime(timezone=True), nullable=False),
        sa.Column("received_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("severity", sa.Integer(), nullable=False),
        sa.Column("facility", sa.String(length=32), nullable=False),
        sa.Column("app", sa.String(length=64), nullable=False),
        sa.Column("host", sa.String(length=255), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("source", sa.String(length=32), nullable=False),
        _node_fk("log_entries"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_log_entries")),
    )
    op.create_index(op.f("ix_log_entries_ts"), "log_entries", ["ts"])
    op.create_index("ix_log_entries_node_ts", "log_entries", ["node_id", "ts"])


def downgrade() -> None:
    op.drop_index("ix_log_entries_node_ts", table_name="log_entries")
    op.drop_index(op.f("ix_log_entries_ts"), table_name="log_entries")
    op.drop_table("log_entries")
    op.drop_index("ix_config_snapshots_node_name_created", table_name="config_snapshots")
    op.drop_index(op.f("ix_config_snapshots_node_id"), table_name="config_snapshots")
    op.drop_table("config_snapshots")
