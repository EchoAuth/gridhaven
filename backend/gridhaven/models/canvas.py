import enum
from typing import Any

from sqlalchemy import CheckConstraint, Enum, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.types import JSON

from gridhaven.db import Base, TimestampMixin


class ZoneKind(enum.StrEnum):
    zone = "zone"
    vlan = "vlan"


class NodeType(enum.StrEnum):
    server = "server"
    vm = "vm"
    container = "container"
    switch = "switch"
    router = "router"
    ap = "ap"
    nas = "nas"
    iot = "iot"
    service = "service"


class LinkKind(enum.StrEnum):
    ethernet = "ethernet"
    wifi = "wifi"
    vlan = "vlan"
    virtual = "virtual"


def _enum(cls: type[enum.Enum], name: str) -> Enum:
    return Enum(cls, name=name, native_enum=False, create_constraint=False, length=16)


class Canvas(TimestampMixin, Base):
    __tablename__ = "canvases"
    __table_args__ = (CheckConstraint("length(name) BETWEEN 1 AND 80", name="name_length"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80), unique=True)
    description: Mapped[str] = mapped_column(Text, default="")
    viewport_json: Mapped[dict[str, Any]] = mapped_column(
        JSON, default=lambda: {"x": 0, "y": 0, "zoom": 1}
    )
    is_default: Mapped[bool] = mapped_column(default=False)
    layout_saved: Mapped[bool] = mapped_column(default=False)

    zones: Mapped[list["Zone"]] = relationship(
        back_populates="canvas", cascade="all, delete-orphan", passive_deletes=True
    )
    nodes: Mapped[list["Node"]] = relationship(
        back_populates="canvas", cascade="all, delete-orphan", passive_deletes=True
    )
    links: Mapped[list["Link"]] = relationship(
        back_populates="canvas", cascade="all, delete-orphan", passive_deletes=True
    )


class Zone(TimestampMixin, Base):
    __tablename__ = "zones"

    id: Mapped[int] = mapped_column(primary_key=True)
    canvas_id: Mapped[int] = mapped_column(ForeignKey("canvases.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(80))
    kind: Mapped[ZoneKind] = mapped_column(_enum(ZoneKind, "zonekind"), default=ZoneKind.zone)
    vlan_id: Mapped[int | None] = mapped_column(default=None)
    color: Mapped[str] = mapped_column(String(32), default="slate")
    x: Mapped[float] = mapped_column(default=0.0)
    y: Mapped[float] = mapped_column(default=0.0)
    width: Mapped[float] = mapped_column(default=400.0)
    height: Mapped[float] = mapped_column(default=300.0)
    collapsed: Mapped[bool] = mapped_column(default=False)

    canvas: Mapped[Canvas] = relationship(back_populates="zones")


class Node(TimestampMixin, Base):
    __tablename__ = "nodes"

    id: Mapped[int] = mapped_column(primary_key=True)
    canvas_id: Mapped[int] = mapped_column(ForeignKey("canvases.id", ondelete="CASCADE"))
    zone_id: Mapped[int | None] = mapped_column(ForeignKey("zones.id", ondelete="SET NULL"))
    type: Mapped[NodeType] = mapped_column(_enum(NodeType, "nodetype"))
    label: Mapped[str] = mapped_column(String(120))
    hostname: Mapped[str] = mapped_column(String(255), default="")
    ip: Mapped[str] = mapped_column(String(64), default="")
    mac: Mapped[str] = mapped_column(String(32), default="")
    notes: Mapped[str] = mapped_column(Text, default="")
    x: Mapped[float] = mapped_column(default=0.0)
    y: Mapped[float] = mapped_column(default=0.0)
    parent_id: Mapped[int | None] = mapped_column(ForeignKey("nodes.id", ondelete="SET NULL"))
    meta_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    model_slug: Mapped[str | None] = mapped_column(String(80), default=None)

    canvas: Mapped[Canvas] = relationship(back_populates="nodes")
    checks: Mapped[list["Check"]] = relationship(  # noqa: F821
        back_populates="node", cascade="all, delete-orphan", passive_deletes=True
    )


class Link(TimestampMixin, Base):
    __tablename__ = "links"
    __table_args__ = (CheckConstraint("source_id != target_id", name="no_self_link"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    canvas_id: Mapped[int] = mapped_column(ForeignKey("canvases.id", ondelete="CASCADE"))
    source_id: Mapped[int] = mapped_column(ForeignKey("nodes.id", ondelete="CASCADE"))
    target_id: Mapped[int] = mapped_column(ForeignKey("nodes.id", ondelete="CASCADE"))
    kind: Mapped[LinkKind] = mapped_column(_enum(LinkKind, "linkkind"), default=LinkKind.ethernet)
    label: Mapped[str] = mapped_column(String(120), default="")
    vlan_id: Mapped[int | None] = mapped_column(default=None)
    speed_mbps: Mapped[int | None] = mapped_column(default=None)

    canvas: Mapped[Canvas] = relationship(back_populates="links")
    bond: Mapped["Bond | None"] = relationship(  # noqa: F821
        primaryjoin="Bond.link_id == Link.id",
        foreign_keys="Bond.link_id",
        viewonly=True,
        uselist=False,
    )

    @property
    def bond_id(self) -> int | None:
        return self.bond.id if self.bond is not None else None

    @property
    def member_count(self) -> int:
        return len(self.bond.cables) if self.bond is not None else 0
