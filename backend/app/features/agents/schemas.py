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


class GroupAgentKeyOut(AgentKeyOut):
    person_name: str
    mine: bool


class AgentKeyCreate(BaseModel):
    workspace_id: uuid.UUID
    name: str = Field(default="", max_length=80)


class AgentKeyMade(AgentKeyOut):
    secret: str


class AgentChangeOut(BaseModel):
    id: uuid.UUID
    workspace_id: uuid.UUID
    workspace_name: str
    workspace_kind: Literal["personal", "group"]
    target_kind: Literal["item", "set"]
    action: Literal["made", "changed", "deleted", "link_on", "link_off"]
    target_id: uuid.UUID
    target_state: Literal["present", "deleted", "gone"]
    name: str
    name_before: str
    key_name: str
    person_name: str
    mine: bool
    created_at: datetime
    undone_at: datetime | None
    set_link_on: bool = False
