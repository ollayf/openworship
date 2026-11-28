from typing import Literal

from app.features.items.content.base import (
    Chords,
    ContentBase,
    HiddenLangs,
    LangCode,
    Role,
    RoleAlign,
)


class SongContent(ContentBase):
    chords: Chords | None = None
    songLayout: Literal["multilang", "response"] | None = None
    langs: list[LangCode] | None = None
    langsShown: list[LangCode] | None = None
    showRoles: bool | None = None
    roleAlign: RoleAlign | None = None
    langLinesPer: int | None = None
    hiddenLangs: HiddenLangs | None = None
    customBreaks: bool | None = None
    lineRoles: list[Role | None] | None = None
