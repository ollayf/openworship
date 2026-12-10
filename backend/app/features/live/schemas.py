import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class VideoCmd(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Literal["play", "pause", "restart", "stop"]
    nonce: int
    seekTo: float | None = None


class LiveState(BaseModel):
    model_config = ConfigDict(extra="forbid")
    entryId: str | None = None
    setId: str | None = None
    slideId: str | None = None
    slideOcc: int | None = None
    blackout: bool = False
    clear: bool = False
    blackoutFadeMs: int | None = None
    videoCmd: VideoCmd | None = None
    videoEnded: bool | None = None
    refresh: int | None = None


Slot = Literal["computer", "phone"]


class LiveOut(BaseModel):
    id: uuid.UUID
    set_id: uuid.UUID
    workspace_id: uuid.UUID
    operator_id: uuid.UUID | None
    projection_code: str
    projection_url: str
    sheet_code: str
    sheet_url: str
    join_code: str
    join_url: str
    state: LiveState
    seq: int
    started_at: datetime
    last_change_at: datetime
    ended_at: datetime | None
    screens: int | None = None
    held: list[Slot] = Field(default_factory=list)
    control: Literal["yes", "ask", "no"] | None = None
    content: str | None = None
    channel: dict[str, Any] | None = None


class StateReport(BaseModel):
    seq: int = Field(ge=0)
    state: LiveState
    device: str | None = Field(default=None, min_length=8, max_length=64)


class ControlIn(BaseModel):
    device: str = Field(min_length=8, max_length=64)
    slot: Slot
    take: bool = False


class BeatIn(BaseModel):
    device: str = Field(min_length=8, max_length=64)


class JoinOut(BaseModel):
    live_id: uuid.UUID
    set_id: uuid.UUID
    workspace_id: uuid.UUID
    may_control: bool


class ListenIn(BaseModel):
    topic: str = Field(min_length=1, max_length=200)
