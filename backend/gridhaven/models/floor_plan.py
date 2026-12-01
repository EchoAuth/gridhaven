from sqlalchemy import CheckConstraint, Float, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from gridhaven.db import Base, TimestampMixin
from gridhaven.models.canvas import Node
from gridhaven.models.rack import Rack


class FloorPlan(TimestampMixin, Base):
    """A floor plan image of a canvas; pins place nodes or racks on it (x/y as 0..1 fractions)."""

    __tablename__ = "floor_plans"
    __table_args__ = (UniqueConstraint("canvas_id", "name"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    canvas_id: Mapped[int] = mapped_column(ForeignKey("canvases.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(80))
    notes: Mapped[str] = mapped_column(Text, default="")
    image_file: Mapped[str | None] = mapped_column(String(80), default=None)
    image_mime: Mapped[str | None] = mapped_column(String(40), default=None)
    image_width: Mapped[int | None] = mapped_column(default=None)
    image_height: Mapped[int | None] = mapped_column(default=None)

    pins: Mapped[list["FloorPin"]] = relationship(
        back_populates="floor_plan",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="FloorPin.id",
    )


class FloorPin(TimestampMixin, Base):
    """A node or a rack placed on a floor plan."""

    __tablename__ = "floor_pins"
    __table_args__ = (
        CheckConstraint(
            "(node_id IS NULL) <> (rack_id IS NULL)",
            name="one_target",
        ),
        CheckConstraint("x BETWEEN 0 AND 1", name="x_range"),
        CheckConstraint("y BETWEEN 0 AND 1", name="y_range"),
        UniqueConstraint("floor_plan_id", "node_id", name="uq_floor_pins_plan_node"),
        UniqueConstraint("floor_plan_id", "rack_id", name="uq_floor_pins_plan_rack"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    floor_plan_id: Mapped[int] = mapped_column(ForeignKey("floor_plans.id", ondelete="CASCADE"))
    node_id: Mapped[int | None] = mapped_column(
        ForeignKey("nodes.id", ondelete="CASCADE"), default=None
    )
    rack_id: Mapped[int | None] = mapped_column(
        ForeignKey("racks.id", ondelete="CASCADE"), default=None
    )
    x: Mapped[float] = mapped_column(Float)
    y: Mapped[float] = mapped_column(Float)
    label: Mapped[str] = mapped_column(String(80), default="")

    floor_plan: Mapped[FloorPlan] = relationship(back_populates="pins")
    node: Mapped[Node | None] = relationship(viewonly=True)
    rack: Mapped[Rack | None] = relationship(viewonly=True)
