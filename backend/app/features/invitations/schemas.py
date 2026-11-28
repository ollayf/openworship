import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class InvitationCreate(BaseModel):
    role: Literal["admin", "member"] = "member"
    days: int = Field(default=14, ge=1, le=90)


class InvitationOut(BaseModel):
    id: uuid.UUID
    workspace_id: uuid.UUID
    role: Literal["admin", "member"]
    code: str
    url: str
    created_at: datetime
    expires_at: datetime
    accepted_at: datetime | None
    revoked_at: datetime | None


class InvitationPreview(BaseModel):
    workspace_id: uuid.UUID
    workspace_name: str
    role: Literal["admin", "member"]
    already_member: bool
