import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, ForeignKey, Index, Integer, Text, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.models_common import nullable_time, utcnow, uuid_pk


class LiveSession(Base):
    __tablename__ = "live_sessions"
    __table_args__ = (
        Index(
            "live_sessions_one_per_set",
            "set_id",
            unique=True,
            postgresql_where=text("ended_at is null"),
        ),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    set_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("sets.id", ondelete="CASCADE"))
    operator_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    projection_code: Mapped[str] = mapped_column("screen_code", Text, unique=True)
    join_code: Mapped[str] = mapped_column(Text, unique=True)
    sheet_code: Mapped[str] = mapped_column(Text, unique=True)
    controls: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    state: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    seq: Mapped[int] = mapped_column(Integer, default=0)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    last_change_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    ended_at: Mapped[datetime | None] = nullable_time()


class ListenerGrant(Base):
    __tablename__ = "listener_grants"
    __table_args__ = (Index("listener_grants_checked_in", "topic", "checked_in_at"),)
    viewer_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    topic: Mapped[str] = mapped_column(Text, primary_key=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    checked_in_at: Mapped[datetime | None] = nullable_time()
