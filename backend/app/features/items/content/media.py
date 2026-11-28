from pydantic import Field

from app.features.items.content.base import ContentBase


class MediaContent(ContentBase):
    autoAdvanceMs: int | None = Field(default=None, ge=0)
    loop: bool | None = None
    dissolveMs: int | None = Field(default=None, ge=0)
    loopSection: bool | None = None
