import uuid
from datetime import datetime

from sqlalchemy import (
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base
from app.features.workspaces.models import User
from app.models_common import created_at, nullable_time, utcnow, uuid_pk


class Set(Base):
    __tablename__ = "sets"
    __table_args__ = (
        UniqueConstraint("id", "workspace_id", name="sets_id_workspace"),
        Index("sets_workspace", "workspace_id", "deleted_at"),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(Text, default="")
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    updated_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = created_at()
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    deleted_at: Mapped[datetime | None] = nullable_time()
    adder: Mapped[User | None] = relationship(foreign_keys=[created_by], viewonly=True)


class SetEntry(Base):
    __tablename__ = "set_entries"
    __table_args__ = (
        ForeignKeyConstraint(
            ["set_id", "workspace_id"], ["sets.id", "sets.workspace_id"], ondelete="CASCADE"
        ),
        ForeignKeyConstraint(
            ["item_id", "workspace_id"], ["items.id", "items.workspace_id"], ondelete="CASCADE"
        ),
        Index("set_entries_set", "set_id", "position"),
        Index("set_entries_item", "item_id"),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    workspace_id: Mapped[uuid.UUID] = mapped_column()
    set_id: Mapped[uuid.UUID] = mapped_column()
    item_id: Mapped[uuid.UUID] = mapped_column()
    position: Mapped[int] = mapped_column(Integer)
    arrangement: Mapped[list[str] | None] = mapped_column(JSONB, nullable=True)
    hidden_sections: Mapped[list[str] | None] = mapped_column(JSONB, nullable=True)


class SetLink(Base):
    __tablename__ = "set_links"
    set_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("sets.id", ondelete="CASCADE"), primary_key=True
    )
    code: Mapped[str] = mapped_column(Text, unique=True)
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = created_at()
