import uuid
from datetime import datetime

from pydantic import BaseModel, Field

from app.features.items.schemas import ItemOut


class EntryIn(BaseModel):
    id: uuid.UUID | None = None
    item_id: uuid.UUID
    arrangement: list[str] | None = Field(default=None, max_length=500)
    hidden_sections: list[str] | None = Field(default=None, max_length=500)


class EntryOut(BaseModel):
    id: uuid.UUID
    item_id: uuid.UUID
    position: int
    arrangement: list[str] | None
    hidden_sections: list[str] | None


class LiveSummary(BaseModel):
    id: uuid.UUID
    screen_code: str
    screen_url: str
    join_url: str
    started_at: datetime
    operator_id: uuid.UUID | None


class SetLinkOut(BaseModel):
    code: str
    url: str


class SetOut(BaseModel):
    id: uuid.UUID
    workspace_id: uuid.UUID
    title: str
    version: int
    entries: list[EntryOut]
    live: LiveSummary | None
    link: SetLinkOut | None
    created_by: uuid.UUID | None
    added_by: str | None
    created_at: datetime
    updated_at: datetime
    deleted_at: datetime | None = None


class SetDetail(SetOut):
    items: list[ItemOut]


class SetCreate(BaseModel):
    id: uuid.UUID | None = None
    title: str = Field(default="", max_length=300)
    entries: list[EntryIn] = Field(default_factory=list, max_length=500)


class SetSave(BaseModel):
    title: str = Field(max_length=300)
    entries: list[EntryIn] = Field(max_length=500)
    version: int
