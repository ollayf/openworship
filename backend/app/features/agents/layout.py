import math
import re
import unicodedata
from dataclasses import dataclass
from typing import Any

STAGE_W = 1920
STAGE_H = 1080
PAD_X = 96
PAD_Y = 80
REM = 16
TEXT_REM = 3.75
TEXT_LEADING = 1.375
TITLE_REM = 4.5
TITLE_LEADING = 1.25
TITLE_GAP = 40
REF_REM = 1.875
REF_LEADING = 1.5
REF_GAP = 48
STACK_REF_GAP = 12
STACK_GAP = 40
FIT_MIN = 0.4
LATIN_EM = 0.52
WIDE_EM = 1.0
SMALL_BELOW = 0.85
CROWDED_LINES = 6
LONG_LINE_WRAPS = 2

CHORD = re.compile(r"\(([A-G][#b♯♭]?[^()\s]{0,8})\)")
INLINE_MARK = re.compile(r"\*\*|__|~~")

NOTE = (
    "Warnings are estimates from the slide's layout (1920x1080, text 60px at font size 1, "
    "about {chars} characters a line, {lines} lines fit before the text shrinks, "
    "more than {crowded} lines is called crowded). "
    "Open the Preview link to see the real Slides."
)


@dataclass
class Estimate:
    lines: int
    scale: float
    long_lines: list[int]


def _char_em(ch: str) -> float:
    if unicodedata.east_asian_width(ch) in ("W", "F"):
        return WIDE_EM
    return LATIN_EM


def text_width(text: str, px: float) -> float:
    return sum(_char_em(c) for c in text) * px


def usable_width() -> int:
    return STAGE_W - 2 * PAD_X


def usable_height() -> int:
    return STAGE_H - 2 * PAD_Y


def chars_per_line(font_scale: float = 1.0) -> int:
    return int(usable_width() // (LATIN_EM * TEXT_REM * REM * font_scale))


def lines_that_fit(font_scale: float = 1.0) -> int:
    return int(usable_height() // (TEXT_REM * REM * font_scale * TEXT_LEADING))


def wrapped(text: str, px: float) -> int:
    clean = INLINE_MARK.sub("", CHORD.sub("", text))
    total = 0
    for line in clean.split("\n"):
        total += max(1, math.ceil(text_width(line.strip(), px) / usable_width()))
    return total


def _ref_height(scale: float) -> float:
    return REF_REM * REM * scale * REF_LEADING


def estimate(
    slide: dict[str, Any], font_scale: float = 1.0, stacked: list[str] | None = None
) -> Estimate:
    text_px = TEXT_REM * REM * font_scale
    line_h = text_px * TEXT_LEADING
    height = 0.0
    count = 0
    long_lines: list[int] = []
    if slide.get("title"):
        title_px = TITLE_REM * REM * font_scale
        height += wrapped(slide["title"], title_px) * title_px * TITLE_LEADING + TITLE_GAP
    by_version = slide.get("linesByVersion") or {}
    if stacked and by_version:
        shown = [v for v in stacked if by_version.get(v)]
        for i, v in enumerate(shown):
            n = wrapped(by_version[v], text_px)
            count += n
            height += n * line_h + _ref_height(font_scale) + STACK_REF_GAP
            if i < len(shown) - 1:
                height += STACK_GAP
    else:
        for i, line in enumerate(slide.get("lines") or []):
            n = wrapped(line, text_px)
            count += n
            height += n * line_h
            if slide.get("kind") in ("lyric", "point") and n >= LONG_LINE_WRAPS:
                long_lines.append(i + 1)
        if slide.get("reference") and slide.get("kind") == "scripture":
            height += _ref_height(font_scale) + REF_GAP
        if slide.get("attribution"):
            height += _ref_height(font_scale) + REF_GAP
    scale = 1.0 if height <= usable_height() else usable_height() / height
    return Estimate(count, scale, long_lines)


def warnings(
    slide: dict[str, Any], font_scale: float = 1.0, stacked: list[str] | None = None
) -> list[str]:
    kind = slide.get("kind")
    if kind in ("image", "video", "blank"):
        return []
    has_text = bool(slide.get("lines") or slide.get("title") or (slide.get("linesByVersion") or {}))
    if not has_text:
        return ["This slide has no text"]
    found = estimate(slide, font_scale, stacked)
    out: list[str] = []
    if found.scale < FIT_MIN:
        out.append(
            f"{found.lines} lines on this slide: too much to fit even at the smallest size "
            f"({round(FIT_MIN * 100)}%), so the end will be cut off. Split it into more slides"
        )
    elif found.scale < SMALL_BELOW:
        out.append(
            f"{found.lines} lines on this slide, the text will be small "
            f"(about {round(found.scale * 100)}% of the normal size)"
        )
    elif found.scale < 1:
        out.append(
            f"{found.lines} lines on this slide, the text will shrink a little "
            f"(about {round(found.scale * 100)}%)"
        )
    elif found.lines > CROWDED_LINES:
        out.append(
            f"{found.lines} lines on this slide: it fills the screen and is hard to read from "
            "the back. 2 to 4 lines a slide read best"
        )
    for n in found.long_lines:
        out.append(
            f"Line {n} is longer than about {chars_per_line(font_scale)} characters "
            "and will wrap onto two lines"
        )
    return out


def note(font_scale: float = 1.0) -> str:
    return NOTE.format(
        chars=chars_per_line(font_scale), lines=lines_that_fit(font_scale), crowded=CROWDED_LINES
    )
