from typing import Any

from sqlalchemy import String
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.types import JSON

from gridhaven.db import Base, TimestampMixin


class DeviceModel(TimestampMixin, Base):
    """A user-defined device model; built-ins live in YAML files, not here."""

    __tablename__ = "device_models"

    id: Mapped[int] = mapped_column(primary_key=True)
    slug: Mapped[str] = mapped_column(String(80), unique=True)
    vendor: Mapped[str] = mapped_column(String(80))
    name: Mapped[str] = mapped_column(String(120))
    kind: Mapped[str] = mapped_column(String(16))
    height_u: Mapped[int] = mapped_column(default=0)
    layout_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    specs_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
