import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

Role = Literal["owner", "admin", "member"]


class UserOut(BaseModel):
    id: uuid.UUID
    email: str
    display_name: str


class WorkspaceOut(BaseModel):
    id: uuid.UUID
    kind: Literal["personal", "group"]
    name: str
    role: Role
    plan: str
    settings: dict[str, Any]
    created_at: datetime
    owner_id: uuid.UUID | None = None


class MeOut(BaseModel):
    user: UserOut
    workspaces: list[WorkspaceOut]


class MeUpdate(BaseModel):
    display_name: str = Field(max_length=80)


class GroupCreate(BaseModel):
    id: uuid.UUID | None = None
    name: str = Field(min_length=1, max_length=80)


class WorkspaceUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=80)


class SettingsPatch(BaseModel):
    settings: dict[str, Any]


class MemberOut(BaseModel):
    user_id: uuid.UUID
    email: str
    display_name: str
    role: Role
    joined_at: datetime


class MemberUpdate(BaseModel):
    role: Literal["admin", "member"]


class TransferOwnership(BaseModel):
    user_id: uuid.UUID
