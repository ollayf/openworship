import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import CheckConstraint, ForeignKey, Index, Integer, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.models_common import created_at, nullable_time, uuid_pk


class AgentKey(Base):
    __tablename__ = "agent_keys"
    __table_args__ = (Index("agent_keys_owner", "user_id", "workspace_id"),)
    id: Mapped[uuid.UUID] = uuid_pk()
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(Text, default="")
    hint: Mapped[str] = mapped_column(Text, default="")
    key_hash: Mapped[str] = mapped_column(Text, unique=True)
    created_at: Mapped[datetime] = created_at()
    last_used_at: Mapped[datetime | None] = nullable_time()
    switched_off_at: Mapped[datetime | None] = nullable_time()


class AgentChange(Base):
    __tablename__ = "agent_changes"
    __table_args__ = (
        CheckConstraint("target_kind in ('item','set')", name="agent_changes_target_kind"),
        CheckConstraint(
            "action in ('made','changed','deleted','link_on','link_off')",
            name="agent_changes_action",
        ),
        Index("agent_changes_workspace", "workspace_id", "created_at"),
        Index("agent_changes_created", "created_at"),
        Index("agent_changes_target", "target_id", "created_at"),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    agent_key_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("agent_keys.id", ondelete="SET NULL"), nullable=True
    )
    target_kind: Mapped[str] = mapped_column(Text)
    action: Mapped[str] = mapped_column(Text, default="changed", server_default="changed")
    target_id: Mapped[uuid.UUID] = mapped_column()
    name_before: Mapped[str] = mapped_column(Text, default="")
    before: Mapped[dict[str, Any]] = mapped_column(JSONB)
    version_after: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = created_at()
    undone_at: Mapped[datetime | None] = nullable_time()
