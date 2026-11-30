import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class AgentKeyOut(BaseModel):
    id: uuid.UUID
    workspace_id: uuid.UUID
    workspace_name: str
    workspace_kind: Literal["personal", "group"]
    name: str
    hint: str
    created_at: datetime
    last_used_at: datetime | None


class AgentKeyCreate(BaseModel):
    workspace_id: uuid.UUID
    name: str = Field(default="", max_length=80)


class AgentKeyMade(AgentKeyOut):
    secret: str
