from sqlalchemy import CheckConstraint, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from gridhaven.db import Base, TimestampMixin


class Bond(TimestampMixin, Base):
    """Cables running between the same two devices, shown as one Map link (a LAG)."""

    __tablename__ = "bonds"
    __table_args__ = (CheckConstraint("a_node_id < b_node_id", name="node_order"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    canvas_id: Mapped[int] = mapped_column(ForeignKey("canvases.id", ondelete="CASCADE"))
    a_node_id: Mapped[int] = mapped_column(ForeignKey("nodes.id", ondelete="CASCADE"))
    b_node_id: Mapped[int] = mapped_column(ForeignKey("nodes.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(40))
    mode: Mapped[str] = mapped_column(String(16), default="lacp")
    link_id: Mapped[int | None] = mapped_column(
        ForeignKey("links.id", ondelete="SET NULL"), default=None
    )

    cables: Mapped[list["Cable"]] = relationship(  # noqa: F821
        primaryjoin="Cable.bond_id == Bond.id",
        foreign_keys="Cable.bond_id",
        viewonly=True,
        order_by="Cable.id",
    )
