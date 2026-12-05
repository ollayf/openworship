import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

ItemKind = Literal["song", "scripture", "media", "message"]


class ItemOut(BaseModel):
    id: uuid.UUID
    workspace_id: uuid.UUID
    kind: ItemKind
    title: str
    content: dict[str, Any]
    format: int
    version: int
    created_by: uuid.UUID | None
    added_by: str | None = None
    updated_by: uuid.UUID | None
    created_at: datetime
    updated_at: datetime
    deleted_at: datetime | None = None


class ItemCreate(BaseModel):
    id: uuid.UUID | None = None
    kind: ItemKind
    title: str = Field(default="", max_length=300)
    content: dict[str, Any] = Field(default_factory=dict)


class ItemSave(BaseModel):
    title: str = Field(max_length=300)
    content: dict[str, Any]
    version: int
    kind: ItemKind | None = None


class ItemCopy(BaseModel):
    workspace_id: uuid.UUID
    id: uuid.UUID | None = None
