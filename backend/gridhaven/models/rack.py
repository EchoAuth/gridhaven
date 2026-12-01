from sqlalchemy import CheckConstraint, Float, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from gridhaven.db import Base, TimestampMixin
from gridhaven.models.canvas import Node


class Rack(TimestampMixin, Base):
    """An equipment rack on a canvas; devices are mounted in its units (bottom U = 1)."""

    __tablename__ = "racks"
    __table_args__ = (
        UniqueConstraint("canvas_id", "name"),
        CheckConstraint("height_u BETWEEN 1 AND 60", name="height_range"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    canvas_id: Mapped[int] = mapped_column(ForeignKey("canvases.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(80))
    location: Mapped[str] = mapped_column(String(120), default="")
    height_u: Mapped[int] = mapped_column(default=42)
    power_budget_w: Mapped[float | None] = mapped_column(Float, default=None)
    notes: Mapped[str] = mapped_column(Text, default="")

    units: Mapped[list["RackUnit"]] = relationship(
        back_populates="rack",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="RackUnit.position_u, RackUnit.id",
    )


class RackUnit(TimestampMixin, Base):
    """One device mounted in a rack; a node sits in at most one rack."""

    __tablename__ = "rack_units"
    __table_args__ = (
        CheckConstraint("position_u >= 1", name="position_min"),
        CheckConstraint("height_u BETWEEN 1 AND 10", name="height_range"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    rack_id: Mapped[int] = mapped_column(ForeignKey("racks.id", ondelete="CASCADE"))
    node_id: Mapped[int] = mapped_column(ForeignKey("nodes.id", ondelete="CASCADE"), unique=True)
    position_u: Mapped[int]
    height_u: Mapped[int] = mapped_column(default=1)
    face: Mapped[str] = mapped_column(String(8), default="front")
    power_draw_w: Mapped[float | None] = mapped_column(Float, default=None)

    rack: Mapped[Rack] = relationship(back_populates="units")
    node: Mapped[Node] = relationship(viewonly=True)
