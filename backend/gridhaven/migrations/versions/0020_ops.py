"""backup jobs, ups devices and pending updates

Revision ID: 0020
Revises: 0019
Create Date: 2026-12-08 09:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0020"
down_revision: str | None = "0019"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _common() -> list[sa.Column | sa.Constraint]:
    return [
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("node_id", sa.Integer(), nullable=False),
    ]


def _tail(table: str) -> list[sa.Column | sa.Constraint]:
    return [
        sa.Column("source", sa.String(length=32), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["node_id"],
            ["nodes.id"],
            name=op.f(f"fk_{table}_node_id_nodes"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{table}")),
    ]


def upgrade() -> None:
    op.create_table(
        "backup_jobs",
        *_common(),
        sa.Column("name", sa.String(length=128), nullable=False),
        sa.Column("tool", sa.String(length=64), nullable=False),
        sa.Column("target", sa.String(length=255), nullable=False),
        sa.Column("last_run_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_status", sa.String(length=16), nullable=False),
        sa.Column("last_size_bytes", sa.BigInteger(), nullable=True),
        sa.Column("max_age_hours", sa.Integer(), nullable=False),
        *_tail("backup_jobs"),
        sa.UniqueConstraint("node_id", "name", "source", name=op.f("uq_backup_jobs_node_id")),
    )
    op.create_index(op.f("ix_backup_jobs_node_id"), "backup_jobs", ["node_id"])
    op.create_table(
        "ups_devices",
        *_common(),
        sa.Column("name", sa.String(length=128), nullable=False),
        sa.Column("load_pct", sa.Double(), nullable=True),
        sa.Column("runtime_s", sa.Integer(), nullable=True),
        sa.Column("battery_pct", sa.Double(), nullable=True),
        sa.Column("on_battery", sa.Boolean(), nullable=False),
        sa.Column("observed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("warn_runtime_s", sa.Integer(), nullable=False),
        *_tail("ups_devices"),
        sa.UniqueConstraint("node_id", "name", "source", name=op.f("uq_ups_devices_node_id")),
    )
    op.create_index(op.f("ix_ups_devices_node_id"), "ups_devices", ["node_id"])
    op.create_table(
        "pending_updates",
        *_common(),
        sa.Column("package", sa.String(length=255), nullable=False),
        sa.Column("current_version", sa.String(length=128), nullable=False),
        sa.Column("new_version", sa.String(length=128), nullable=False),
        sa.Column("security", sa.Boolean(), nullable=False),
        sa.Column("manager", sa.String(length=32), nullable=False),
        sa.Column("observed_at", sa.DateTime(timezone=True), nullable=True),
        *_tail("pending_updates"),
        sa.UniqueConstraint(
            "node_id", "package", "manager", "source", name=op.f("uq_pending_updates_node_id")
        ),
    )
    op.create_index(op.f("ix_pending_updates_node_id"), "pending_updates", ["node_id"])


def downgrade() -> None:
    op.drop_index(op.f("ix_pending_updates_node_id"), table_name="pending_updates")
    op.drop_table("pending_updates")
    op.drop_index(op.f("ix_ups_devices_node_id"), table_name="ups_devices")
    op.drop_table("ups_devices")
    op.drop_index(op.f("ix_backup_jobs_node_id"), table_name="backup_jobs")
    op.drop_table("backup_jobs")
