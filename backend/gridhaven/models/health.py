import enum
from datetime import datetime
from typing import Any

from sqlalchemy import JSON, DateTime, Enum, ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from gridhaven.db import Base, TimestampMixin


class HealthKind(enum.StrEnum):
    cert = "cert"
    pool = "pool"
    psu = "psu"
    sensor = "sensor"
    disk = "disk"
    container = "container"
    unit = "unit"


class HealthState(enum.StrEnum):
    ok = "ok"
    warn = "warn"
    degraded = "degraded"
    unknown = "unknown"


def _enum(cls: type[enum.Enum], name: str) -> Enum:
    return Enum(cls, name=name, native_enum=False, create_constraint=False, length=16)


class HealthItem(TimestampMixin, Base):
    """One hardware or software health fact about a device (a cert, a pool, a PSU, ...)."""

    __tablename__ = "health_items"
    __table_args__ = (UniqueConstraint("node_id", "kind", "name", "source"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    node_id: Mapped[int] = mapped_column(ForeignKey("nodes.id", ondelete="CASCADE"), index=True)
    kind: Mapped[HealthKind] = mapped_column(_enum(HealthKind, "healthkind"))
    name: Mapped[str] = mapped_column(String(128))
    source: Mapped[str] = mapped_column(String(32), default="manual")
    data: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    state: Mapped[HealthState] = mapped_column(
        _enum(HealthState, "healthstate"), default=HealthState.unknown
    )
    detail: Mapped[str] = mapped_column(String(255), default="")
    observed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    warn_override: Mapped[float | None] = mapped_column(default=None)
    crit_override: Mapped[float | None] = mapped_column(default=None)
