import uuid
from datetime import datetime

from sqlalchemy import ForeignKey, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.models_common import created_at, uuid_pk


class Feedback(Base):
    __tablename__ = "feedback"
    id: Mapped[uuid.UUID] = uuid_pk()
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    category: Mapped[str] = mapped_column(Text)
    message: Mapped[str] = mapped_column(Text)
    device: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = created_at()
