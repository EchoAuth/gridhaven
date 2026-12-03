"""enrolment keys

Revision ID: 0024
Revises: 0023
Create Date: 2026-12-12 09:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0024"
down_revision: str | None = "0023"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "enrolment_keys",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=80), nullable=False),
        sa.Column("key_hash", sa.String(length=64), nullable=False),
        sa.Column("prefix", sa.String(length=8), nullable=False),
        sa.Column("canvas_id", sa.Integer(), nullable=True),
        sa.Column("tags", sa.JSON(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("max_uses", sa.Integer(), nullable=True),
        sa.Column("uses", sa.Integer(), nullable=False),
        sa.Column("revoked", sa.Boolean(), nullable=False),
        sa.Column("last_used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["canvas_id"],
            ["canvases.id"],
            name=op.f("fk_enrolment_keys_canvas_id_canvases"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_enrolment_keys")),
        sa.UniqueConstraint("key_hash", name=op.f("uq_enrolment_keys_key_hash")),
    )
    with op.batch_alter_table("agent_tokens") as batch:
        batch.add_column(sa.Column("enrolment_key_id", sa.Integer(), nullable=True))
        batch.create_foreign_key(
            op.f("fk_agent_tokens_enrolment_key_id_enrolment_keys"),
            "enrolment_keys",
            ["enrolment_key_id"],
            ["id"],
            ondelete="SET NULL",
        )
    with op.batch_alter_table("agents") as batch:
        batch.add_column(
            sa.Column("machine_id", sa.String(length=64), nullable=False, server_default="")
        )


def downgrade() -> None:
    with op.batch_alter_table("agents") as batch:
        batch.drop_column("machine_id")
    with op.batch_alter_table("agent_tokens") as batch:
        batch.drop_constraint(
            op.f("fk_agent_tokens_enrolment_key_id_enrolment_keys"), type_="foreignkey"
        )
        batch.drop_column("enrolment_key_id")
    op.drop_table("enrolment_keys")
