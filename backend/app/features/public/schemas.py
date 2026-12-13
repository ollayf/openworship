import uuid
from typing import Any, Literal

from pydantic import BaseModel

from app.features.live.schemas import LiveState


class PublicItem(BaseModel):
    id: uuid.UUID
    kind: Literal["song", "scripture", "media", "message"]
    title: str
    content: dict[str, Any]


class PublicEntry(BaseModel):
    id: uuid.UUID
    item_id: uuid.UUID
    arrangement: list[str] | None
    hidden_sections: list[str] | None


class PublicSet(BaseModel):
    id: uuid.UUID
    title: str
    entries: list[PublicEntry]
    items: list[PublicItem]
    settings: dict[str, Any]


class PublicLive(BaseModel):
    seq: int
    state: LiveState


class LinkCodes(BaseModel):
    projection: str
    sheet: str
    join: str


class ScreenView(BaseModel):
    set: PublicSet
    live: PublicLive
    channel: dict[str, Any]
    codes: LinkCodes


class SessionView(BaseModel):
    set: PublicSet
    live: PublicLive
    channel: dict[str, Any]
    codes: LinkCodes


class PreviewView(BaseModel):
    kind: Literal["item", "set"]
    expires_at: int
    set: PublicSet
