"""remote neighbour fields on node_ports

Revision ID: 0011
Revises: 0010
Create Date: 2026-12-01 21:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0011"
down_revision: str | None = "0010"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_STR = (
    ("remote_chassis_id", 64),
    ("remote_port_id", 64),
    ("remote_name", 255),
    ("remote_ip", 64),
)


def upgrade() -> None:
    with op.batch_alter_table("node_ports") as batch:
        for name, length in _STR:
            batch.add_column(
                sa.Column(name, sa.String(length=length), nullable=False, server_default="")
            )
        batch.add_column(sa.Column("remote_macs", sa.JSON(), nullable=False, server_default="[]"))


def downgrade() -> None:
    with op.batch_alter_table("node_ports") as batch:
        batch.drop_column("remote_macs")
        for name, _ in reversed(_STR):
            batch.drop_column(name)
