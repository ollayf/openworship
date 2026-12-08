import json
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Annotated, Any, Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy.orm import Session

from app.access import Access
from app.features.agents import changes, guide, layout
from app.features.agents.models import AgentKey
from app.features.agents.sections import section_keys
from app.features.items import content as content_defs
from app.features.items import service as items
from app.features.items.content import chords
from app.features.items.content.base import MAX_SLIDES
from app.features.items.models import Item
from app.features.items.schemas import ItemOut
from app.features.media import links
from app.features.public import preview
from app.features.scripture import builder, passages, versions
from app.features.scripture import service as scripture_service
from app.features.sets import service as sets
from app.features.sets.models import Set, SetLink
from app.features.sets.schemas import EntryIn, SetLinkOut, SetOut

WRITABLE = ("song", "scripture", "message")
LIST_LIMIT = 200
SET_VIEW_CHARS = 14_000
KEYS_CHARS = 400
TITLE_CHARS = 120
WARNED_SHOWN = 3
IDS_SHOWN = 50
LONG_ITEM_CHARS = 12_000
WARNED_IN_LONG = 30
LONG_ITEM = (
    "This item is long, so its slides are not repeated in words: read them in the item's content."
)
VIEW_ITEM = "Call view with this id to read every slide and get a Preview link."
VIEW_SET = (
    "Call view with this id to check every item and get a Preview link: that is the link to give "
    "your person for their own look. The Set link is only for sharing the Set with other people, "
    "when your person asks for that."
)
READ_ITEM = "To read an item's slides in words or its full content, call view with that item's id."
WARNED_LISTED = 10
SET_LINK_READS = (
    "Anyone holding this Set link can read the whole Set without an account until it is "
    "switched off: here with set_link off, or by your person in the app."
)
SHARE_ONLY = (
    "Switch the Set link on only when your person asks to share the Set with other people; for "
    "their own look, give them the Preview link from view."
)
SET_LINK_ENDED = "Followers who open it now are told the Set link is switched off."
LIVE_LINK = (
    "This set is live on a Screen right now, so nothing was changed: its Set link can be "
    "switched off once that Live session ends, or by your person in the app."
)
STALE_SET = (
    "Someone else changed this set since you opened it. It is now version {now}: view it again "
    "and redo your change on that version."
)
WORDS_CHARS = 200
LIST_CHARS = 14_000
CHAPTERS_PER_PASSAGE = 5
CHAPTERS_PER_CALL = 20
MAX_REFERENCE = 100
MAX_VERSES_STACKED = 2
MAX_SHOWN_LANGS = 4
RESTORE = (
    "Your person can restore it for 30 days in Settings, Recently deleted; you cannot restore it "
    "yourself."
)
Reference = Annotated[str, Field(min_length=1, max_length=MAX_REFERENCE)]


class ToolError(Exception):
    def __init__(
        self,
        message: str,
        kind: str = "invalid",
        field: str | None = None,
        log_message: str | None = None,
    ):
        super().__init__(message)
        self.message = message
        self.kind = kind
        self.field = field
        self.log_message = log_message or message

    @property
    def log_field(self) -> str | None:
        return safe_field(self.field)


@dataclass
class Context:
    db: Session
    access: Access
    key: AgentKey
    fetch: passages.Fetcher = field(
        default_factory=lambda: passages.Fetcher(scripture_service.live_get)
    )
    notes: list[str] = field(default_factory=list)


@dataclass
class Reply:
    text: str
    data: dict[str, Any]


class Args(BaseModel):
    model_config = ConfigDict(extra="forbid")


class GuideArgs(Args):
    topic: Literal["song", "scripture", "message", "media", "set"] | None = None
    language: str | None = Field(default=None, max_length=20)


class ViewArgs(Args):
    id: uuid.UUID | None = None
    search: str | None = Field(default=None, max_length=200)
    start: int | None = Field(default=None, ge=1, le=500)


class ScriptureArgs(Args):
    references: list[Reference] = Field(default_factory=list, min_length=1, max_length=20)
    versions: list[Annotated[str, Field(max_length=40)]] = Field(min_length=1, max_length=2)
    verses_per_slide: int = Field(default=1, ge=1, le=10)
    keep_line_breaks: bool = False


class CreateItemArgs(Args):
    kind: Literal["song", "scripture", "message", "media"]
    title: str | None = Field(default=None, max_length=300)
    content: dict[str, Any] | None = None
    scripture: ScriptureArgs | None = None


class UpdateItemArgs(Args):
    id: uuid.UUID
    version: int
    title: str | None = Field(default=None, max_length=300)
    content: dict[str, Any] | None = None
    scripture: ScriptureArgs | None = None


class IdArgs(Args):
    id: uuid.UUID


class EntryArgs(Args):
    item_id: uuid.UUID
    arrangement: list[str] | None = Field(default=None, max_length=500)
    hidden_sections: list[str] | None = Field(default=None, max_length=500)


class CreateSetArgs(Args):
    title: str = Field(min_length=1, max_length=300)
    items: list[EntryArgs] = Field(default_factory=list, max_length=500)
    set_link: Literal["on", "off"] | None = None


class UpdateSetArgs(Args):
    id: uuid.UUID
    version: int
    title: str | None = Field(default=None, min_length=1, max_length=300)
    items: list[EntryArgs] | None = Field(default=None, max_length=500)
    set_link: Literal["on", "off"] | None = None


def _now(exc: HTTPException) -> object:
    detail = exc.detail if isinstance(exc.detail, dict) else {}
    return (detail.get("current") or {}).get("version", "newer")


def _http(exc: HTTPException, field: str | None = None) -> ToolError:
    detail = exc.detail
    message = detail.get("message", "") if isinstance(detail, dict) else str(detail)
    kind = {400: "invalid", 403: "forbidden", 404: "not_found", 409: "conflict"}.get(
        exc.status_code, "unavailable" if exc.status_code in (502, 503) else "error"
    )
    return ToolError(message, kind, field)


def _font_scale(access: Access, kind: str) -> float:
    name = "songTemplate" if kind == "song" else "scriptureTemplate"
    template = (access.workspace.settings or {}).get(name) or {}
    value = template.get("fontScale") if isinstance(template, dict) else None
    return float(value) if isinstance(value, int | float) and value > 0 else 1.0


def _stacked(content: dict[str, Any]) -> list[str] | None:
    keys = content.get("versions") or []
    slides = content.get("slides") or []
    if len(keys) > 1 and any(s.get("linesByVersion") for s in slides):
        return list(keys)
    return None


def _words(slide: dict[str, Any], stacked: list[str] | None) -> str:
    kind = slide.get("kind")
    lines = slide.get("lines") or []
    if kind == "image":
        return "(a picture)"
    if kind == "video":
        source = slide.get("videoSource")
        return f"(a YouTube video {slide.get('youtubeId')})" if source == "youtube" else "(a video)"
    if kind == "blank":
        return "(blank)"
    if kind == "scripture":
        by_version = slide.get("linesByVersion") or {}
        refs = slide.get("referencesByVersion") or {}
        if stacked and by_version:
            return " || ".join(
                f"{refs.get(v, versions.abbr(v))}: {by_version[v]}"
                for v in stacked
                if by_version.get(v)
            )
        return f"{slide.get('reference') or '(no reference)'}: {' / '.join(lines)}"
    if kind == "point":
        parts = [f"{slide.get('pointType') or 'statement'}:"]
        if slide.get("title"):
            parts.append(f"{slide['title']} —")
        parts.append(" / ".join(lines))
        if slide.get("attribution"):
            parts.append(f"— {slide['attribution']}")
        return " ".join(parts)
    return " / ".join(lines)


def _slides_report(access: Access, kind: str, content: dict[str, Any]) -> list[dict[str, Any]]:
    scale = _font_scale(access, kind)
    stacked = _stacked(content)
    out = []
    for n, slide in enumerate(content.get("slides") or [], start=1):
        label = slide.get("kind", "")
        if slide.get("section"):
            label += f" · {slide['section']}"
        out.append(
            {
                "n": n,
                "id": slide.get("id"),
                "label": label,
                "words": _words(slide, stacked),
                "warnings": layout.warnings(slide, scale, stacked),
            }
        )
    return out


def _cut(text: str, most: int) -> str:
    return text if len(text) <= most else text[: most - 1] + "…"


def _report_text(report: list[dict[str, Any]], most: int | None = None) -> str:
    lines = []
    for s in report[:most]:
        lines.append(f"  {s['n']}. [{s['label']}] {_cut(s['words'], WORDS_CHARS)}")
        lines.extend(f"     ! {w}" for w in s["warnings"])
    if most is not None and len(report) > most:
        lines.append(f"  and {len(report) - most} more: call view with this id to see them all")
    return "\n".join(lines) if lines else "  (no slides)"


def _item_in_workspace(ctx: Context, item_id: uuid.UUID) -> Item:
    item = ctx.db.get(Item, item_id)
    if item is None or item.deleted_at is not None or item.workspace_id != ctx.access.workspace.id:
        raise ToolError("No item with this id in this workspace", "not_found", "id")
    return item


def _set_in_workspace(ctx: Context, set_id: uuid.UUID) -> Set:
    s = ctx.db.get(Set, set_id)
    if s is None or s.deleted_at is not None or s.workspace_id != ctx.access.workspace.id:
        raise ToolError("No set with this id in this workspace", "not_found", "id")
    return s


def _instead(version: versions.Version, readable: frozenset[int] | None) -> str:
    close = ", ".join(versions.nearby(version.key, readable))
    return (
        f"The app can't use {version.abbr} either for now, so there is nothing for your person "
        f"to add there. Versions that load here: {close}. More are listed in guide topic "
        "scripture."
    )


def _keys(args: ScriptureArgs) -> list[str]:
    found: list[str] = []
    readable = scripture_service.readable_youversion()
    for i, wanted in enumerate(args.versions):
        version = versions.resolve(wanted)
        where = f"scripture.versions.{i}"
        if version is None:
            near = versions.nearest(wanted, readable)
            said = (
                f"The nearest here: {', '.join(near)}."
                if near
                else f"Use an abbreviation such as {', '.join(versions.examples(readable))}."
            )
            raise ToolError(
                f"Unknown version {wanted!r}. {said} Guide topic 'scripture' lists every version "
                "that works on this server.",
                field=where,
                log_message="Unknown version",
            )
        if version.yv_id is not None and not readable:
            raise ToolError(
                f"{version.abbr} is read from YouVersion, which isn't set up on this server. "
                + _instead(version, readable),
                "unavailable",
                where,
                log_message="YouVersion isn't set up",
            )
        if version.yv_id is not None and version.yv_id not in (readable or ()):
            raise ToolError(
                f"{versions.refused_message(version.key)} " + _instead(version, readable),
                "unavailable",
                where,
                log_message="Version not available with this key",
            )
        if version.key in found:
            raise ToolError("Give two different versions", field=where)
        found.append(version.key)
    return found


def _check_reference(ref: str, where: str) -> int:
    if len(ref) > MAX_REFERENCE:
        raise ToolError(f"A reference is at most {MAX_REFERENCE} characters", field=where)
    parsed = passages.parse_reference(ref)
    if parsed is None:
        raise ToolError(
            f"Couldn't read the reference {ref!r}. Use an English book name: "
            '"John 3:16", "John 3", "John 3:16-18" or "John 3:21-4:2".',
            field=where,
            log_message="Couldn't read a reference",
        )
    chapters = parsed.end_chapter - parsed.start_chapter + 1
    if chapters < 1 or chapters > CHAPTERS_PER_PASSAGE:
        raise ToolError(
            f"A passage may span 1 to {CHAPTERS_PER_PASSAGE} chapters. Split it into several.",
            field=where,
        )
    return chapters


def _check_chapters(total: int, where: str) -> None:
    if total > CHAPTERS_PER_CALL:
        raise ToolError(
            f"One call may fetch at most {CHAPTERS_PER_CALL} chapters. Make several items.",
            field=where,
        )


def _fetching(where: str) -> Callable[[passages.PassageError], ToolError]:
    return lambda exc: ToolError(str(exc), "invalid", where)


def _note_verses_per_slide(ctx: Context, args: ScriptureArgs) -> None:
    if len(args.versions) > 1 and args.verses_per_slide > MAX_VERSES_STACKED:
        ctx.notes.append(
            f"verses_per_slide {args.verses_per_slide} was made {MAX_VERSES_STACKED}: with two "
            f"versions a slide holds at most {MAX_VERSES_STACKED} verses."
        )


def _scripture_content(ctx: Context, args: ScriptureArgs) -> builder.Built:
    if not args.references:
        raise ToolError("Give at least one reference", field="scripture.references")
    refs: list[str] = []
    total = 0
    for i, given in enumerate(args.references):
        for ref in passages.split_references(given):
            total += _check_reference(ref, f"scripture.references.{i}")
            refs.append(ref)
    _check_chapters(total, "scripture.references")
    keys = _keys(args)
    _note_verses_per_slide(ctx, args)
    try:
        return builder.scripture_item(
            ctx.fetch, refs, keys, args.verses_per_slide, args.keep_line_breaks
        )
    except passages.PassageError as exc:
        raise _fetching("scripture.references")(exc) from exc


def _expand_message(
    ctx: Context, content: dict[str, Any], args: ScriptureArgs | None
) -> dict[str, Any]:
    slides = content.get("slides")
    if not isinstance(slides, list):
        return content
    if len(slides) > MAX_SLIDES:
        raise ToolError(f"An item has at most {MAX_SLIDES} slides", field="content.slides")
    wanted = {i for i, s in enumerate(slides) if isinstance(s, dict) and "passage" in s}
    if not wanted:
        return content
    if args is None:
        raise ToolError(
            "A message with passages needs `scripture` with the versions to fetch them in",
            field="scripture",
        )
    for i in sorted(wanted):
        if not isinstance(slides[i]["passage"], str) or set(slides[i]) != {"passage"}:
            raise ToolError(
                'A passage slide is just {"passage": "John 3:16"}',
                field=f"content.slides.{i}.passage",
            )
    held = [
        {"id": uuid.uuid4().hex, "kind": "blank"} if i in wanted else s
        for i, s in enumerate(slides)
    ]
    checked = _checked("message", {**content, "slides": held})
    others = [s for i, s in enumerate(checked["slides"]) if i not in wanted]
    keys = _keys(args)
    _note_verses_per_slide(ctx, args)
    total = 0
    out: list[Any] = []
    fetched: list[dict[str, Any]] = []
    imports: list[str] = []
    for i, slide in enumerate(checked["slides"]):
        if i not in wanted:
            out.append(slide)
            continue
        where = f"content.slides.{i}.passage"
        for ref in passages.split_references(slides[i]["passage"]):
            total += _check_reference(ref, where)
            _check_chapters(total, where)
            try:
                built, _ = builder.message_passage(
                    ctx.fetch,
                    others + fetched,
                    ref,
                    keys,
                    args.verses_per_slide,
                    args.keep_line_breaks,
                )
            except passages.PassageError as exc:
                raise _fetching(where)(exc) from exc
            out.extend(built)
            fetched.extend(built)
            imports.append(ref)
    expanded = {**checked, "slides": out}
    if len(keys) > 1:
        expanded["versions"] = keys
        expanded["scriptureImports"] = list(content.get("scriptureImports") or []) + imports
    return expanded


def _pictures(content: dict[str, Any]) -> dict[str, str]:
    found: dict[str, str] = {}
    for i, slide in enumerate(content.get("slides") or []):
        if not isinstance(slide, dict):
            continue
        for name in ("imageUrl", "videoUrl"):
            if slide.get(name):
                found[f"content.slides.{i}.{name}"] = links.plain(slide[name])
    return found


def _path_to(value: Any, key: str, path: str) -> str | None:
    if isinstance(value, str):
        return path if key in links.keys_in(value) else None
    if isinstance(value, dict):
        pairs: Any = value.items()
    elif isinstance(value, list):
        pairs = enumerate(value)
    else:
        return None
    for name, inner in pairs:
        found = _path_to(inner, key, f"{path}.{name}")
        if found:
            return found
    return None


def _no_new_pictures(content: dict[str, Any], before: dict[str, Any] | None) -> None:
    refusal = (
        "An Agent can't add pictures or videos. Keep the ones already in this item, "
        "or ask your person to add them in the app."
    )
    kept = set(_pictures(before or {}).values())
    for where, value in _pictures(content).items():
        if value not in kept:
            raise ToolError(refusal, "forbidden", where)
    for key in sorted(links.keys_in(content) - links.keys_in(before or {})):
        raise ToolError(refusal, "forbidden", _path_to(content, key, "content") or "content")


def _checked(kind: str, content: dict[str, Any]) -> dict[str, Any]:
    try:
        return content_defs.check(kind, content)
    except content_defs.ContentError as exc:
        where = f"content.{exc.field}" if exc.field else "content"
        raise ToolError(
            f"{exc} (see guide topic {kind!r})",
            field=where,
            log_message=f"Invalid {kind} content: {exc.reason}",
        ) from exc


def _has_slides(content: dict[str, Any]) -> None:
    if not content.get("slides"):
        raise ToolError("An item needs at least one slide", field="content.slides")


def _title(given: str, what: str) -> str:
    title = given.strip()
    if not title:
        raise ToolError(f"Give the {what} a title", field="title")
    return title


def _without(content: dict[str, Any] | None, *names: str) -> dict[str, Any]:
    return {k: v for k, v in (content or {}).items() if k not in names}


def _item_reply(ctx: Context, shown: ItemOut, verb: str) -> Reply:
    report = _slides_report(ctx.access, shown.kind, shown.content)
    flagged = sum(1 for s in report if s["warnings"])
    text = (
        f'{verb} {shown.kind} "{shown.title}" (id {shown.id}, version {shown.version}) '
        f"with {len(report)} slides."
    )
    warned = [s for s in report if s["warnings"]]
    if flagged:
        text += f" {flagged} slides have warnings (estimates):\n" + _report_text(
            warned, WARNED_LISTED
        )
    text += "".join(f"\nNote: {n}" for n in ctx.notes)
    text += f"\n{VIEW_ITEM}"
    data = {
        "id": str(shown.id),
        "kind": shown.kind,
        "title": shown.title,
        "version": shown.version,
        "slides": len(report),
        "warnings": [
            {
                "n": s["n"],
                "label": s["label"],
                "words": _cut(s["words"], WORDS_CHARS),
                "warnings": s["warnings"],
            }
            for s in warned[:WARNED_LISTED]
        ],
        "slides_with_warnings": flagged,
        "next": VIEW_ITEM,
    }
    if ctx.notes:
        data["notes"] = list(ctx.notes)
    return Reply(text, data)


def run_guide(ctx: Context, args: GuideArgs) -> Reply:
    text, data = guide.render(args.topic, scripture_service.readable_youversion(), args.language)
    return Reply(text, data)


def _view_list(ctx: Context, search: str | None) -> Reply:
    found_items, all_items = items.summaries(ctx.db, ctx.access, search, LIST_LIMIT)
    found_sets, all_sets = sets.summaries(ctx.db, ctx.access, search, LIST_LIMIT)
    ws = ctx.access.workspace
    used = 0

    def fits(line: str, row: dict[str, Any]) -> bool:
        nonlocal used
        size = len(line) + len(json.dumps(row, ensure_ascii=False))
        if used + size > LIST_CHARS:
            return False
        used += size
        return True

    set_lines: list[str] = []
    set_rows: list[dict[str, Any]] = []
    for s in found_sets:
        title = _cut(s.title, TITLE_CHARS)
        line = f"- {title or '(untitled)'} · id {s.id} · version {s.version} · {s.items} items" + (
            " · live now" if s.live else ""
        )
        if s.linked:
            line += " · Set link on"
        row = {
            "id": str(s.id),
            "title": title,
            "version": s.version,
            "items": s.items,
            "live": bool(s.live),
            "set_link": bool(s.linked),
        }
        if not fits(line, row):
            break
        set_lines.append(line)
        set_rows.append(row)
    item_lines: list[str] = []
    item_rows: list[dict[str, Any]] = []
    for i in found_items:
        title = _cut(i.title, TITLE_CHARS)
        line = (
            f"- [{i.kind}] {title or '(untitled)'} · id {i.id} · version {i.version} · "
            f"{i.slides} slides"
        )
        row = {
            "id": str(i.id),
            "kind": i.kind,
            "title": title,
            "version": i.version,
            "slides": i.slides,
        }
        if not fits(line, row):
            break
        item_lines.append(line)
        item_rows.append(row)
    lines = [f'Workspace "{ws.name}" ({ws.kind}).', f"Sets ({all_sets}):", *set_lines]
    lines += [f"Items ({all_items}):", *item_lines]
    cut = None
    if len(set_rows) < all_sets or len(item_rows) < all_items:
        cut = (
            f"Listed {len(set_rows)} of {all_sets} sets and {len(item_rows)} of {all_items} "
            "items: search to narrow it."
        )
        lines.append(cut)
    data: dict[str, Any] = {
        "workspace": {"id": str(ws.id), "name": ws.name, "kind": ws.kind},
        "sets_total": all_sets,
        "items_total": all_items,
        "sets": set_rows,
        "items": item_rows,
    }
    if cut:
        data["cut"] = cut
    return Reply("\n".join(lines), data)


def _link_expiry() -> int:
    return int(time.time()) + preview.LIFETIME


def _view_item(ctx: Context, item: Item) -> Reply:
    shown = items.out(item)
    shown.content = links.signed(shown.content, item.workspace_id, _link_expiry())
    report = _slides_report(ctx.access, shown.kind, shown.content)
    url = preview.url("item", item.id)
    note = layout.note(_font_scale(ctx.access, shown.kind))
    full = shown.model_dump(mode="json")
    whole = json.dumps(full, ensure_ascii=False)
    keys = section_keys(shown.content.get("slides") or [])
    data: dict[str, Any] = {"item": full, "section_keys": keys}
    if len(whole) <= LONG_ITEM_CHARS:
        slides = f"Slides in words:\n{_report_text(report)}"
        data["slides"] = [{**r, "words": _cut(r["words"], WORDS_CHARS)} for r in report]
    else:
        warned = [r for r in report if r["warnings"]]
        listed = warned[:WARNED_IN_LONG]
        slides = f"{LONG_ITEM} {len(warned)} slides have warnings"
        slides += f" (the first {len(listed)} listed):" if len(listed) < len(warned) else ":"
        for r in listed:
            slides += f"\n  {r['n']}. [{r['label']}]" + "".join(
                f"\n     ! {w}" for w in r["warnings"]
            )
        data["slides_left_out"] = LONG_ITEM
        data["slides_with_warnings"] = len(warned)
        data["slides"] = [{k: r[k] for k in ("n", "id", "label", "warnings")} for r in listed]
    text = (
        f'[{shown.kind}] "{shown.title}" · id {shown.id} · version {shown.version}\n'
        f"Section keys: {', '.join(keys) or 'none'}\n"
        f"{slides}\n{note}\n"
        f"Preview link (read-only, no account, valid one hour): {url}\n"
        f"The item in full:\n{whole}"
    )
    data["warnings_note"] = note
    data["preview_url"] = url
    return Reply(text, data)


def _capped(keys: list[str] | None) -> tuple[list[str], int]:
    shown: list[str] = []
    used = 0
    for key in keys or []:
        used += len(key) + 2
        if used > KEYS_CHARS and shown:
            break
        shown.append(key)
    return shown, len(keys or []) - len(shown)


def _listed(name: str, keys: list[str], cut: int) -> str:
    more = f" (and {cut} more not shown)" if cut else ""
    return f" · {name} {', '.join(keys) or 'none'}{more}"


def _entry(ctx: Context, n: int, entry: Any, item: ItemOut) -> tuple[str, dict[str, Any]]:
    slides = item.content.get("slides") or []
    report = _slides_report(ctx.access, item.kind, item.content)
    flagged = [r for r in report if r["warnings"]]
    title = item.title if len(item.title) <= TITLE_CHARS else item.title[: TITLE_CHARS - 1] + "…"
    keys, keys_cut = _capped(section_keys(slides))
    line = (
        f'{n}. "{title}" [{item.kind}] · {len(slides)} slides · id {item.id} · '
        f"version {item.version}" + _listed("section keys", keys, keys_cut)
    )
    data: dict[str, Any] = {
        "n": n,
        "item_id": str(item.id),
        "kind": item.kind,
        "title": title,
        "version": item.version,
        "slides": len(slides),
        "section_keys": keys,
    }
    if keys_cut:
        data["section_keys_not_shown"] = keys_cut
    for name, field_name in (("arrangement", "arrangement"), ("hidden", "hidden_sections")):
        wanted = getattr(entry, field_name)
        if wanted:
            shown, cut = _capped(wanted)
            line += _listed(name, shown, cut)
            data[field_name] = shown
            if cut:
                data[f"{field_name}_not_shown"] = cut
    some = flagged[:WARNED_SHOWN]
    if flagged:
        line += f"\n   {len(flagged)} slides have warnings: " + "; ".join(
            f"slide {r['n']}: {r['warnings'][0]}"
            + (f" (+{len(r['warnings']) - 1} more)" if len(r["warnings"]) > 1 else "")
            for r in some
        )
        if len(flagged) > len(some):
            line += f"; and {len(flagged) - len(some)} more slides (view the item for all)"
        data["slides_with_warnings"] = len(flagged)
        data["warned_slides"] = [r["n"] for r in some]
        data["warnings"] = [
            {"n": r["n"], "warning": r["warnings"][0], "more_on_this_slide": len(r["warnings"]) - 1}
            for r in some
        ]
    return line, data


def _view_set(ctx: Context, s: Set, start: int = 1) -> Reply:
    detail = sets.detail(ctx.db, s)
    by_id = {i.id: i for i in detail.items}
    url = preview.url("set", s.id)
    total = len(detail.entries)
    head = f'Set "{detail.title}" · id {detail.id} · version {detail.version} · {total} items' + (
        " · live now" if detail.live else ""
    )
    link_text, link_data = _link_said(detail.link)
    lines = [
        head,
        f"Preview link (read-only, no account, valid one hour): {url}",
        link_text,
        READ_ITEM,
    ]
    entries: list[dict[str, Any]] = []
    used = 0
    n = start
    for entry in detail.entries[start - 1 :]:
        line, data = _entry(ctx, n, entry, by_id[entry.item_id])
        size = len(line) + len(json.dumps(data, ensure_ascii=False))
        if entries and used + size > SET_VIEW_CHARS:
            break
        used += size
        lines.append(line)
        entries.append(data)
        n += 1
    last = start + len(entries) - 1
    more = last < total
    paging = None
    if not entries:
        paging = f"This set has {total} items: start {start} is past the end."
    elif more:
        paging = (
            f"Items {start}-{last} of {total} are listed: call view with this id and start "
            f"{last + 1} for the next ones."
        )
    if paging:
        lines.append(paging)
    note = layout.note()
    lines.append(note)
    data = {
        "set": {
            "id": str(detail.id),
            "title": detail.title,
            "version": detail.version,
            "items": total,
            "live": detail.live is not None,
        },
        "preview_url": url,
        "set_link": link_data,
        "entries": entries,
        "next_start": last + 1 if more else None,
        "warnings_note": note,
        "read_item": READ_ITEM,
    }
    if paging:
        data["paging"] = paging
    return Reply("\n".join(lines), data)


def run_view(ctx: Context, args: ViewArgs) -> Reply:
    if args.id is None:
        return _view_list(ctx, args.search)
    item = ctx.db.get(Item, args.id)
    if (
        item is not None
        and item.deleted_at is None
        and item.workspace_id == ctx.access.workspace.id
    ):
        return _view_item(ctx, item)
    s = ctx.db.get(Set, args.id)
    if s is None or s.deleted_at is not None or s.workspace_id != ctx.access.workspace.id:
        raise ToolError("No item or set with this id in this workspace", "not_found", "id")
    return _view_set(ctx, s, args.start or 1)


def _writable(kind: str) -> None:
    if kind not in WRITABLE:
        raise ToolError(
            "An Agent can read a media item and add it to a set, but can't create, change or "
            "delete one: it would need pictures uploaded in the app.",
            "forbidden",
            "kind",
        )


def _lines_in_turn(runs: dict[str, list[str]], shown: list[str]) -> tuple[list[str], list[str]]:
    lines: list[str] = []
    langs: list[str] = []
    for lang in shown:
        for text in runs.get(lang, []):
            if text:
                lines.append(text)
                langs.append(lang)
    return lines, langs


def _languages(content: dict[str, Any]) -> dict[str, Any]:
    if content.get("songLayout") != "multilang":
        return content
    langs = content.get("langs")
    if (
        not isinstance(langs, list)
        or not langs
        or any(lang not in guide.LANGS for lang in langs)
        or len(set(langs)) != len(langs)
    ):
        raise ToolError(
            'langs: give each language once, as codes from guide topic song (such as ["en", "es"])',
            field="content.langs",
        )
    asked = content.get("langsShown")
    picked = [lang for lang in asked if lang in langs] if isinstance(asked, list) else []
    shown = (picked or langs)[:MAX_SHOWN_LANGS]
    slides = content.get("slides")
    if not isinstance(slides, list):
        return content
    out: list[Any] = []
    for i, slide in enumerate(slides):
        if not isinstance(slide, dict) or slide.get("kind") != "lyric":
            out.append(slide)
            continue
        where = f"content.slides.{i}.linesByLang"
        by_lang = slide.get("linesByLang")
        if (
            not isinstance(by_lang, dict)
            or not by_lang
            or not all(isinstance(v, str) for v in by_lang.values())
        ):
            raise ToolError(
                "A lyric slide of a song in several languages needs linesByLang: one string per "
                'language, its lines joined by "\\n"',
                field=where,
            )
        unknown = [lang for lang in by_lang if lang not in langs]
        if unknown:
            raise ToolError(f"linesByLang has {unknown[0]!r}, which isn't in langs", field=where)
        runs = {lang: [t.strip() for t in text.split("\n")] for lang, text in by_lang.items()}
        if len({len(run) for run in runs.values()}) > 1:
            raise ToolError(
                "Every language on a slide needs the same number of lines, line N matching line "
                "N: leave a line empty where a language has no words",
                field=where,
            )
        present = {lang: "\n".join(run) for lang, run in runs.items() if any(run)}
        lines, line_langs = _lines_in_turn({k: runs[k] for k in present}, shown)
        rest = {k: v for k, v in slide.items() if k not in ("lines", "lineLangs", "linesByLang")}
        out.append(
            {
                **rest,
                "lines": lines,
                "linesByLang": present,
                **({"lineLangs": line_langs} if line_langs else {}),
            }
        )
    return {**content, "slides": out}


def _new_content(
    ctx: Context,
    kind: str,
    content: dict[str, Any] | None,
    scripture: ScriptureArgs | None,
    current: dict[str, Any] | None,
) -> tuple[dict[str, Any], str | None]:
    if content is not None and content.get("template") is not None:
        look = "song" if kind == "song" else "scripture"
        ctx.notes.append(
            f"content.template is kept but not used: the app, Present and the Preview page draw "
            f"every {kind} with the Workspace's {look} template, which your person sets in the app."
        )
    if kind == "scripture" and scripture is not None:
        built = _scripture_content(ctx, scripture)
        base = _without(current, "slides", "versions", "scriptureImports", "format")
        extra = _without(content, "slides", "versions", "scriptureImports", "format")
        return {**base, **extra, **built.content}, built.title
    if content is None:
        if current is not None:
            return dict(current), None
        hint = (
            "Give `scripture` with references and versions"
            if kind == "scripture"
            else "Give `content` with its slides"
        )
        raise ToolError(f"{hint} (see guide topic {kind!r})", field="content")
    if kind == "message":
        content = _expand_message(ctx, content, scripture)
    if kind == "song":
        content = _chords_shown(ctx, _languages(content))
    return content, None


def _chords_shown(ctx: Context, content: dict[str, Any]) -> dict[str, Any]:
    if content.get("chords") is not None:
        return content
    lines = [
        line
        for slide in content.get("slides") or []
        if isinstance(slide, dict)
        for line in slide.get("lines") or []
        if isinstance(line, str)
    ]
    key = chords.guess_key(lines)
    if key is None:
        return content
    ctx.notes.append(
        f'content.chords was left out, so it is set to {{"key": "{key}", "display": "letters"}}, '
        "the key worked out from the chords. Send content.chords to give the key they are "
        "written in if that is wrong."
    )
    return {**content, "chords": {"key": key, "display": "letters"}}


def run_create_item(ctx: Context, args: CreateItemArgs) -> Reply:
    _writable(args.kind)
    content, made_title = _new_content(ctx, args.kind, args.content, args.scripture, None)
    title = (args.title or "").strip() or (made_title or "")
    if not title:
        raise ToolError("Give the item a title", field="title")
    _checked(args.kind, content)
    _has_slides(content)
    _no_new_pictures(content, None)
    try:
        shown = items.create(ctx.db, ctx.access, args.kind, title, content)
    except HTTPException as exc:
        raise _http(exc, "content") from exc
    changes.note(ctx.db, ctx.access, ctx.key, "item", shown.id, shown.title, shown.version, "made")
    return _item_reply(ctx, shown, "Created")


def _not_live_item(ctx: Context, item: Item, doing: str) -> list[Set]:
    used = sets.sets_using(ctx.db, item.id)
    live = [s for s in used if sets.active_session(ctx.db, s.id) is not None]
    if live:
        raise ToolError(
            f'This item is in "{live[0].title}", which is being presented right now. '
            f"It can be {doing} once that Live session ends.",
            "conflict",
            "id",
            log_message="The item is in a live set",
        )
    return used


def run_update_item(ctx: Context, args: UpdateItemArgs) -> Reply:
    item = _item_in_workspace(ctx, args.id)
    _writable(item.kind)
    _not_live_item(ctx, item, "changed")
    if args.content is None and args.scripture is None and args.title is None:
        raise ToolError("Give a new title, content or scripture", field="content")
    before = links.plain(item.content)
    content, _ = _new_content(ctx, item.kind, args.content, args.scripture, before)
    title = item.title if args.title is None else _title(args.title, "item")
    _checked(item.kind, content)
    if args.content is not None:
        _has_slides(content)
    _no_new_pictures(content, before)
    kept = changes.keep_item(ctx.db, ctx.access, ctx.key, item)
    try:
        shown = items.save(ctx.db, ctx.access.user, item.id, title, content, args.version)
    except HTTPException as exc:
        error = _http(exc, "version" if exc.status_code == 409 else "content")
        if exc.status_code == 409:
            error.message = (
                f"{error.message.split('. Your copy')[0]}. It is now version {_now(exc)}: "
                "view it again and redo your change on that version."
            )
            error.log_message = error.message
        raise error from exc
    reply = _item_reply(ctx, shown, "Saved")
    reply.text += f"\n{changes.said(kept)}"
    reply.data["undo"] = changes.said(kept)
    return reply


def run_delete_item(ctx: Context, args: IdArgs) -> Reply:
    item = _item_in_workspace(ctx, args.id)
    _writable(item.kind)
    title = item.title
    used = _not_live_item(ctx, item, "deleted")
    version = item.version
    items.delete(ctx.db, ctx.access.user, item.id)
    changes.note(ctx.db, ctx.access, ctx.key, "item", args.id, title, version, "deleted")
    text = f'Moved "{title}" (id {args.id}) to Recently deleted. {RESTORE}'
    if used:
        text += f" It was in {len(used)} sets, which no longer show it: " + ", ".join(
            f'"{s.title}" ({s.id})' for s in used
        )
    return Reply(
        text,
        {
            "id": str(args.id),
            "title": title,
            "deleted": True,
            "was_in_sets": [str(s.id) for s in used],
            "was_in_set_titles": [s.title for s in used],
            "restore": RESTORE,
        },
    )


def _entries(ctx: Context, wanted: list[EntryArgs]) -> list[EntryIn]:
    present = items.by_ids(ctx.db, ctx.access.workspace.id, [e.item_id for e in wanted])
    for i, e in enumerate(wanted):
        if e.item_id not in present:
            raise ToolError(
                "No item with this id in this workspace", "not_found", f"items.{i}.item_id"
            )
        known = set(section_keys(present[e.item_id].content.get("slides") or []))
        for name in ("arrangement", "hidden_sections"):
            for j, key in enumerate(getattr(e, name) or []):
                if key not in known:
                    raise ToolError(
                        f"That item has no section {key!r}. Its section keys are: "
                        f"{', '.join(sorted(known)) or 'none'}",
                        field=f"items.{i}.{name}.{j}",
                        log_message="Unknown section key",
                    )
    return [
        EntryIn(item_id=e.item_id, arrangement=e.arrangement, hidden_sections=e.hidden_sections)
        for e in wanted
    ]


def _link_out(ctx: Context, set_id: uuid.UUID) -> SetLinkOut | None:
    link = ctx.db.get(SetLink, set_id)
    return SetLinkOut(code=link.code, url=sets.follow_url(link.code)) if link else None


def _link_said(link: SetLinkOut | None) -> tuple[str, dict[str, Any]]:
    if link is None:
        return "Set link off.", {"on": False, "url": None}
    return (
        f"Set link on: {link.url} {SET_LINK_READS}",
        {"on": True, "url": link.url, "reads": SET_LINK_READS},
    )


def _switch_link(ctx: Context, s: Set, wanted: str | None) -> tuple[str, dict[str, Any]] | None:
    if wanted is None:
        return None
    had = _link_out(ctx, s.id)
    if wanted == "on" and had is None:
        made = sets.link_on(ctx.db, ctx.access.user, s.id, replace=False)
        changes.note(
            ctx.db,
            ctx.access,
            ctx.key,
            "set",
            s.id,
            s.title,
            s.version,
            "link_on",
            {"code": made.code},
        )
        return (
            f"Switched the Set link on: {made.url} {SET_LINK_READS}",
            {"on": True, "url": made.url, "switched": True, "reads": SET_LINK_READS},
        )
    if wanted == "on" and had is not None:
        return (
            f"The Set link was already on and is kept: {had.url} {SET_LINK_READS}",
            {"on": True, "url": had.url, "switched": False, "reads": SET_LINK_READS},
        )
    if had is None:
        return "The Set link was already off.", {"on": False, "url": None, "switched": False}
    sets.link_off(ctx.db, ctx.access.user, s.id)
    changes.note(ctx.db, ctx.access, ctx.key, "set", s.id, s.title, s.version, "link_off")
    return (
        f"Switched the Set link off. {SET_LINK_ENDED}",
        {"on": False, "url": None, "switched": True, "ended": SET_LINK_ENDED},
    )


def _with_link(reply: Reply, told: tuple[str, dict[str, Any]] | None) -> Reply:
    if told is not None:
        reply.text += f" {told[0]}"
        reply.data["set_link"] = told[1]
    return reply


def _set_reply(shown: SetOut, verb: str) -> Reply:
    ids = [str(e.item_id) for e in shown.entries]
    more = len(ids) - IDS_SHOWN
    listed = ", ".join(ids[:IDS_SHOWN]) + (f" and {more} more" if more > 0 else "")
    data: dict[str, Any] = {
        "id": str(shown.id),
        "title": shown.title,
        "version": shown.version,
        "items": ids[:IDS_SHOWN],
        "next": VIEW_SET,
    }
    if more > 0:
        data["items_not_shown"] = more
    return Reply(
        f'{verb} set "{shown.title}" (id {shown.id}, version {shown.version}) with '
        f"{len(shown.entries)} items: {listed or 'none'}. {VIEW_SET}",
        data,
    )


def run_create_set(ctx: Context, args: CreateSetArgs) -> Reply:
    title = _title(args.title, "set")
    entries = _entries(ctx, args.items)
    shown = sets.create(ctx.db, ctx.access, title, entries, None)
    changes.note(ctx.db, ctx.access, ctx.key, "set", shown.id, shown.title, shown.version, "made")
    s = _set_in_workspace(ctx, shown.id)
    return _with_link(_set_reply(shown, "Created"), _switch_link(ctx, s, args.set_link))


def _not_live_set(ctx: Context, s: Set, doing: str) -> None:
    if sets.active_session(ctx.db, s.id) is not None:
        raise ToolError(
            f"This set is being presented right now. It can be {doing} once its Live session ends.",
            "conflict",
            "id",
            log_message="The set is live",
        )


def run_update_set(ctx: Context, args: UpdateSetArgs) -> Reply:
    s = _set_in_workspace(ctx, args.id)
    if (
        args.set_link == "off"
        and sets.active_session(ctx.db, s.id) is not None
        and _link_out(ctx, s.id) is not None
    ):
        raise ToolError(LIVE_LINK, "conflict", "set_link", log_message="The set is live")
    if args.title is None and args.items is None and args.set_link is not None:
        if args.version != s.version:
            raise ToolError(STALE_SET.format(now=s.version), "conflict", "version")
        told = _switch_link(ctx, s, args.set_link)
        return _with_link(_set_reply(sets.out(ctx.db, s), "Kept"), told)
    _not_live_set(ctx, s, "changed")
    current = sets.out(ctx.db, s)
    if args.items is None:
        entries = [
            EntryIn(
                id=e.id,
                item_id=e.item_id,
                arrangement=e.arrangement,
                hidden_sections=e.hidden_sections,
            )
            for e in current.entries
        ]
    else:
        entries = _entries(ctx, args.items)
    title = current.title if args.title is None else _title(args.title, "set")
    kept = changes.keep_set(ctx.db, ctx.access, ctx.key, s)
    try:
        shown = sets.save(ctx.db, ctx.access.user, s.id, title, entries, args.version)
    except HTTPException as exc:
        error = _http(exc, "version" if exc.status_code == 409 else "items")
        if exc.status_code == 409:
            error.message = (
                f"{error.message.split('. Your copy')[0]}. It is now version {_now(exc)}: "
                "view it again and redo your change on that version."
            )
            error.log_message = error.message
        raise error from exc
    reply = _set_reply(shown, "Saved")
    reply.text += f" {changes.said(kept)}"
    reply.data["undo"] = changes.said(kept)
    return _with_link(reply, _switch_link(ctx, s, args.set_link))


def run_delete_set(ctx: Context, args: IdArgs) -> Reply:
    s = _set_in_workspace(ctx, args.id)
    _not_live_set(ctx, s, "deleted")
    title = s.title
    version = s.version
    sets.delete(ctx.db, ctx.access.user, s.id)
    changes.note(ctx.db, ctx.access, ctx.key, "set", args.id, title, version, "deleted")
    return Reply(
        f'Moved set "{title}" (id {args.id}) to Recently deleted. Its items stay. {RESTORE}',
        {
            "id": str(args.id),
            "title": title,
            "deleted": True,
            "items_stay": True,
            "restore": RESTORE,
        },
    )


@dataclass(frozen=True)
class Tool:
    name: str
    title: str
    description: str
    args: type[Args]
    run: Callable[[Context, Any], Reply]
    read_only: bool = False
    destructive: bool = False
    idempotent: bool = False
    open_world: bool = False


ID_FIELD = {"type": "string", "format": "uuid"}
CONTENT_FIELD = {
    "type": "object",
    "description": "The item's document in OpenWorship's shape: {slides: [...], ...}. "
    "Call guide with the kind for the exact shape. In a message, a slide may instead be the "
    'placeholder {"passage": "John 3:16"}, which the server replaces with fetched verse slides.',
    "properties": {"slides": {"type": "array", "minItems": 1, "maxItems": MAX_SLIDES}},
}
TITLE_FIELD = {"type": "string", "minLength": 1, "maxLength": 300, "pattern": "\\S"}
SCRIPTURE_FIELD = {
    "type": "object",
    "description": "For scripture: the references and versions; the server fetches the words. "
    "For a message: the versions its {passage} slides are fetched in.",
    "properties": {
        "references": {
            "type": "array",
            "items": {"type": "string", "minLength": 1, "maxLength": MAX_REFERENCE},
            "minItems": 1,
            "maxItems": 20,
        },
        "versions": {
            "type": "array",
            "items": {"type": "string", "maxLength": 40},
            "minItems": 1,
            "maxItems": 2,
        },
        "verses_per_slide": {"type": "integer", "minimum": 1, "maximum": 10, "default": 1},
        "keep_line_breaks": {"type": "boolean", "default": False},
    },
    "required": ["versions"],
    "additionalProperties": False,
}
ENTRIES_FIELD = {
    "type": "array",
    "maxItems": 500,
    "items": {
        "type": "object",
        "properties": {
            "item_id": ID_FIELD,
            "arrangement": {"type": "array", "items": {"type": "string"}, "maxItems": 500},
            "hidden_sections": {"type": "array", "items": {"type": "string"}, "maxItems": 500},
        },
        "required": ["item_id"],
        "additionalProperties": False,
    },
}
SET_LINK_FIELD = {
    "type": "string",
    "enum": ["on", "off"],
    "description": f"Switch the Set's Set link on or off. {guide.TWO_LINKS} On keeps a link that "
    "is already on. Leave out to leave the Set link as it is.",
}

SCHEMAS: dict[str, dict[str, Any]] = {
    "guide": {
        "type": "object",
        "properties": {
            "topic": {"type": "string", "enum": list(guide.TOPICS)},
            "language": {
                "type": "string",
                "maxLength": 20,
                "description": "With topic scripture: list the versions in this language "
                "(such as es or zh) instead of English.",
            },
        },
        "additionalProperties": False,
    },
    "view": {
        "type": "object",
        "properties": {
            "id": {**ID_FIELD, "description": "An Item's or a Set's id. Leave out to list."},
            "search": {
                "type": "string",
                "maxLength": 200,
                "description": "Words to look for when listing.",
            },
            "start": {
                "type": "integer",
                "minimum": 1,
                "maximum": 500,
                "description": "For a long Set: the item number to list from, as the last "
                "answer said.",
            },
        },
        "additionalProperties": False,
    },
    "create_item": {
        "type": "object",
        "properties": {
            "kind": {"type": "string", "enum": list(WRITABLE)},
            "title": {"type": "string", "maxLength": 300},
            "content": CONTENT_FIELD,
            "scripture": SCRIPTURE_FIELD,
        },
        "required": ["kind"],
        "additionalProperties": False,
    },
    "update_item": {
        "type": "object",
        "properties": {
            "id": ID_FIELD,
            "version": {"type": "integer", "description": "The version you last read."},
            "title": TITLE_FIELD,
            "content": CONTENT_FIELD,
            "scripture": SCRIPTURE_FIELD,
        },
        "required": ["id", "version"],
        "additionalProperties": False,
    },
    "delete_item": {
        "type": "object",
        "properties": {"id": ID_FIELD},
        "required": ["id"],
        "additionalProperties": False,
    },
    "create_set": {
        "type": "object",
        "properties": {"title": TITLE_FIELD, "items": ENTRIES_FIELD, "set_link": SET_LINK_FIELD},
        "required": ["title"],
        "additionalProperties": False,
    },
    "update_set": {
        "type": "object",
        "properties": {
            "id": ID_FIELD,
            "version": {"type": "integer", "description": "The version you last read."},
            "title": TITLE_FIELD,
            "items": {**ENTRIES_FIELD, "description": "The whole new list, in order."},
            "set_link": SET_LINK_FIELD,
        },
        "required": ["id", "version"],
        "additionalProperties": False,
    },
    "delete_set": {
        "type": "object",
        "properties": {"id": ID_FIELD},
        "required": ["id"],
        "additionalProperties": False,
    },
}

TOOLS: dict[str, Tool] = {
    t.name: t
    for t in (
        Tool(
            "guide",
            "Guide",
            "How to build Items and Sets: the rules, the exact shape the server checks for each "
            "kind, and worked examples. Call it first, and with a topic before writing that kind.",
            GuideArgs,
            run_guide,
            read_only=True,
            idempotent=True,
        ),
        Tool(
            "view",
            "View",
            "With no id, list the Workspace's Sets and Items (optionally searched). With an "
            "Item's id, return it in full with each Slide in words, its section keys, estimated "
            "layout warnings and a Preview link that shows the real Slides for one hour. With a "
            "Set's id, return the Preview link and each Item's id, version, section keys, "
            "arrangement and warnings, without the Items' content; a long Set comes in parts "
            "(give start for the next).",
            ViewArgs,
            run_view,
            read_only=True,
            idempotent=True,
        ),
        Tool(
            "create_item",
            "Create item",
            "Create a song, scripture passage or message. For scripture give `scripture` "
            "(references and versions) and the server fetches the words.",
            CreateItemArgs,
            run_create_item,
            open_world=True,
        ),
        Tool(
            "update_item",
            "Update item",
            "Change an Item's title or content, carrying the version you read. Content replaces "
            "the whole document; for scripture, `scripture` fetches the words again.",
            UpdateItemArgs,
            run_update_item,
            destructive=True,
            open_world=True,
        ),
        Tool(
            "delete_item",
            "Delete item",
            "Move an Item to Recently deleted (restorable for 30 days).",
            IdArgs,
            run_delete_item,
            destructive=True,
            idempotent=True,
        ),
        Tool(
            "create_set",
            "Create set",
            "Create a Set: its title and its Items in order, each optionally with an "
            'arrangement or hidden sections. set_link "on" also switches on its Set link, '
            "which lets anyone holding it read the whole Set without an account. "
            f"{SHARE_ONLY}",
            CreateSetArgs,
            run_create_set,
        ),
        Tool(
            "update_set",
            "Update set",
            "Change a Set's title or its whole list of Items, carrying the version you read. "
            'set_link "on" or "off" switches its Set link, which lets anyone holding it '
            "read the whole Set without an account; on its own it leaves the version as it is. "
            f"{SHARE_ONLY}",
            UpdateSetArgs,
            run_update_set,
            destructive=True,
        ),
        Tool(
            "delete_set",
            "Delete set",
            "Move a Set to Recently deleted (restorable for 30 days). Its Items stay.",
            IdArgs,
            run_delete_set,
            destructive=True,
            idempotent=True,
        ),
    )
}


def describe(tool: Tool) -> dict[str, Any]:
    return {
        "name": tool.name,
        "title": tool.title,
        "description": tool.description,
        "inputSchema": SCHEMAS[tool.name],
        "annotations": {
            "title": tool.title,
            "readOnlyHint": tool.read_only,
            "destructiveHint": tool.destructive,
            "idempotentHint": tool.idempotent,
            "openWorldHint": tool.open_world,
        },
    }


def parse_args(tool: Tool, arguments: Any) -> Args:
    try:
        return tool.args.model_validate(arguments if arguments is not None else {})
    except ValidationError as exc:
        first = exc.errors()[0]
        where = ".".join(str(p) for p in first["loc"]) or None
        message = f"{where}: {first['msg']}" if where else first["msg"]
        raise ToolError(f"{message} (see guide)", "invalid", where, first["msg"]) from exc


def _declared(model: Any, found: set[str], seen: set[Any]) -> None:
    seen.add(model)
    for name, info in model.model_fields.items():
        found.add(name)
        for inner in _models_in(info.annotation):
            if inner not in seen:
                _declared(inner, found, seen)


def _models_in(annotation: Any) -> list[Any]:
    if isinstance(annotation, type) and issubclass(annotation, BaseModel):
        return [annotation]
    return [m for arg in getattr(annotation, "__args__", ()) for m in _models_in(arg)]


def _declared_names() -> frozenset[str]:
    found: set[str] = set()
    seen: set[Any] = set()
    for model in (
        CreateItemArgs,
        UpdateItemArgs,
        CreateSetArgs,
        UpdateSetArgs,
        GuideArgs,
        ViewArgs,
        *(m for m, _ in content_defs.DEFINITIONS.values()),
    ):
        _declared(model, found, seen)
    return frozenset(found)


DECLARED = _declared_names()


def safe_field(field: str | None) -> str | None:
    if not field:
        return None
    kept: list[str] = []
    for part in field.split("."):
        if not (part.isdigit() or part in DECLARED):
            break
        kept.append(part)
    return ".".join(kept) or None
