from sqlalchemy import ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from gridhaven.db import Base, TimestampMixin


class Cable(TimestampMixin, Base):
    """A physical cable between two ports, optionally synced to one Map link."""

    __tablename__ = "cables"
    __table_args__ = (
        UniqueConstraint("a_node_id", "a_port_key", "a_side", name="uq_cables_a_end"),
        UniqueConstraint("b_node_id", "b_port_key", "b_side", name="uq_cables_b_end"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    canvas_id: Mapped[int] = mapped_column(ForeignKey("canvases.id", ondelete="CASCADE"))
    a_node_id: Mapped[int] = mapped_column(ForeignKey("nodes.id", ondelete="CASCADE"))
    a_port_key: Mapped[str] = mapped_column(String(48))
    a_side: Mapped[str] = mapped_column(String(8), default="front")
    b_node_id: Mapped[int] = mapped_column(ForeignKey("nodes.id", ondelete="CASCADE"))
    b_port_key: Mapped[str] = mapped_column(String(48))
    b_side: Mapped[str] = mapped_column(String(8), default="front")
    link_id: Mapped[int | None] = mapped_column(
        ForeignKey("links.id", ondelete="SET NULL"), default=None
    )
    bond_id: Mapped[int | None] = mapped_column(
        ForeignKey("bonds.id", ondelete="SET NULL"), default=None
    )
    label: Mapped[str] = mapped_column(String(120), default="")
    color: Mapped[str] = mapped_column(String(16), default="")

    @property
    def a(self) -> tuple[int, str, str]:
        return (self.a_node_id, self.a_port_key, self.a_side)

    @property
    def b(self) -> tuple[int, str, str]:
        return (self.b_node_id, self.b_port_key, self.b_side)
