from typing import Any


def _section_of(s: dict[str, Any]) -> str | None:
    section = s.get("section")
    if isinstance(section, str) and section.strip():
        return section.strip()
    return None


def _unnamed(s: dict[str, Any]) -> bool:
    section = s.get("section")
    return s.get("kind") in (None, "lyric") and isinstance(section, str) and not section.strip()


def section_keys(slides: list[dict[str, Any]]) -> list[str]:
    labels: list[str | None] = []
    current: str | None = None
    last_block: str | None = None
    divider: str | None | bool = False
    first_before = slides[0].get("sectionBefore") if slides else None
    if isinstance(first_before, str):
        divider = first_before.strip() or None
    media_no = 0
    unnamed_no = 0
    for s in slides:
        unnamed = _unnamed(s)
        if unnamed and (s.get("sectionStart") or current != ""):
            unnamed_no += 1
        sec = "" if unnamed else _section_of(s)
        if sec is None and divider is not False:
            sec = divider if isinstance(divider, str) else None
        resolved = sec if sec is not None else current
        kind = s.get("kind")
        if kind == "scripture" and s.get("importIndex") is not None:
            block = f"import:{s['importIndex']}"
        elif kind in ("point", "image", "video", "blank"):
            block = f"media:{media_no}" if divider is not False else "elements"
        elif unnamed:
            block = f"unnamed:{unnamed_no}"
        else:
            block = f"sec:{resolved or ''}"
        if not labels or block != last_block:
            labels.append(resolved)
            current = resolved
        last_block = block
        after = s.get("sectionAfter")
        if isinstance(after, str):
            divider = after.strip() or None
            media_no += 1
            current = None
    seen: dict[str, int] = {}
    keys = []
    for label in labels:
        name = "§none" if label is None else label
        n = seen.get(name, 0)
        seen[name] = n + 1
        keys.append(f"{name}#{n}")
    return keys
