from typing import Any

from pydantic import ValidationError

from app.features.items.content.base import ContentBase
from app.features.items.content.media import MediaContent
from app.features.items.content.message import MessageContent
from app.features.items.content.scripture import ScriptureContent
from app.features.items.content.song import SongContent

CURRENT_FORMAT = 1

DEFINITIONS: dict[str, tuple[type[ContentBase], frozenset[str]]] = {
    "song": (SongContent, frozenset({"lyric", "blank"})),
    "scripture": (ScriptureContent, frozenset({"scripture", "blank"})),
    "media": (MediaContent, frozenset({"image", "video", "blank"})),
    "message": (
        MessageContent,
        frozenset({"point", "scripture", "image", "video", "lyric", "blank"}),
    ),
}


class ContentError(ValueError):
    def __init__(self, message: str, field: str | None = None, reason: str | None = None):
        super().__init__(message)
        self.field = field
        self.reason = reason or message


def upgrade(kind: str, content: dict[str, Any]) -> dict[str, Any]:
    doc = dict(content)
    doc.setdefault("format", CURRENT_FORMAT)
    return doc


def check(kind: str, content: dict[str, Any]) -> dict[str, Any]:
    if kind not in DEFINITIONS:
        raise ContentError(f"Unknown item kind {kind!r}")
    model, allowed = DEFINITIONS[kind]
    try:
        doc = model.model_validate(upgrade(kind, content))
    except ValidationError as exc:
        first = exc.errors()[0]
        where = ".".join(str(p) for p in first["loc"])
        raise ContentError(
            f"Invalid {kind} content at {where}: {first['msg']}", where, first["msg"]
        ) from exc
    bad = sorted({s.kind for s in doc.slides} - allowed)
    if bad:
        raise ContentError(f"Slides of kind {', '.join(bad)} don't belong in a {kind}", "slides")
    return doc.model_dump(exclude_none=True)


def plain_text(title: str, content: dict[str, Any]) -> str:
    parts = [title]
    for slide in content.get("slides", []):
        parts.extend(slide.get("lines") or [])
        for key in ("title", "reference", "section", "attribution"):
            if slide.get(key):
                parts.append(slide[key])
        parts.extend((slide.get("linesByLang") or {}).values())
        parts.extend((slide.get("linesByVersion") or {}).values())
    return "\n".join(p for p in parts if p)
