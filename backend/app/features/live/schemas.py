import uuid
from datetime import datetime
from typing import Literal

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


class LiveOut(BaseModel):
    id: uuid.UUID
    set_id: uuid.UUID
    workspace_id: uuid.UUID
    operator_id: uuid.UUID | None
    screen_code: str
    screen_url: str
    state: LiveState
    seq: int
    started_at: datetime
    last_change_at: datetime
    ended_at: datetime | None
    screens: int | None = None


class StateReport(BaseModel):
    seq: int = Field(ge=0)
    state: LiveState


class ListenIn(BaseModel):
    topic: str = Field(min_length=1, max_length=200)
