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
from app.features.items.content.base import MAX_SLIDES
from app.features.items.models import Item
from app.features.items.schemas import ItemOut
from app.features.media import links
from app.features.public import preview
from app.features.scripture import builder, passages, versions
from app.features.scripture import service as scripture_service
from app.features.sets import service as sets
from app.features.sets.models import Set
from app.features.sets.schemas import EntryIn, SetOut

WRITABLE = ("song", "scripture", "message")
LIST_LIMIT = 200
CHAPTERS_PER_PASSAGE = 5
CHAPTERS_PER_CALL = 20
MAX_REFERENCE = 100
MAX_VERSES_STACKED = 2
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


class ViewArgs(Args):
    id: uuid.UUID | None = None
    search: str | None = Field(default=None, max_length=200)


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


class UpdateSetArgs(Args):
    id: uuid.UUID
    version: int
    title: str | None = Field(default=None, min_length=1, max_length=300)
    items: list[EntryArgs] | None = Field(default=None, max_length=500)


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


def _report_text(report: list[dict[str, Any]]) -> str:
    lines = []
    for s in report:
        lines.append(f"  {s['n']}. [{s['label']}] {s['words']}")
        lines.extend(f"     ! {w}" for w in s["warnings"])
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


def _keys(args: ScriptureArgs) -> list[str]:
    found: list[str] = []
    readable = scripture_service.readable_youversion()
    for i, wanted in enumerate(args.versions):
        version = versions.resolve(wanted)
        where = f"scripture.versions.{i}"
        if version is None:
            raise ToolError(
                f"Unknown version {wanted!r}. Use an abbreviation such as "
                f"{', '.join(versions.examples(readable))} (guide topic 'scripture' lists every "
                "version that works on this server)",
                field=where,
                log_message="Unknown version",
            )
        if version.yv_id is not None and not readable:
            raise ToolError(
                f"{version.abbr} is read from YouVersion, which isn't set up on this server. "
                "Pick a version that isn't on YouVersion, such as ESV, KJV, NKJV or NLT.",
                "unavailable",
                where,
            )
        if version.yv_id is not None and version.yv_id not in (readable or ()):
            raise ToolError(
                versions.refused_message(version.key),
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
    if flagged:
        text += f" {flagged} slides have warnings (estimates):\n" + _report_text(
            [s for s in report if s["warnings"]]
        )
    text += "".join(f"\nNote: {n}" for n in ctx.notes)
    text += "\nCall view with this id to read every slide and get a Preview link."
    data = {
        "id": str(shown.id),
        "kind": shown.kind,
        "title": shown.title,
        "version": shown.version,
        "slides": len(report),
        "warnings": [{"n": s["n"], "warnings": s["warnings"]} for s in report if s["warnings"]],
    }
    if ctx.notes:
        data["notes"] = list(ctx.notes)
    return Reply(text, data)


def run_guide(ctx: Context, args: GuideArgs) -> Reply:
    text, data = guide.render(args.topic, scripture_service.readable_youversion())
    return Reply(text, data)


def _view_list(ctx: Context, search: str | None) -> Reply:
    found_items, all_items = items.summaries(ctx.db, ctx.access, search, LIST_LIMIT)
    found_sets, all_sets = sets.summaries(ctx.db, ctx.access, search, LIST_LIMIT)
    ws = ctx.access.workspace
    lines = [f'Workspace "{ws.name}" ({ws.kind}).', f"Sets ({all_sets}):"]
    lines += [
        f"- {s.title or '(untitled)'} · id {s.id} · version {s.version} · {s.items} items"
        + (" · live now" if s.live else "")
        for s in found_sets
    ]
    lines.append(f"Items ({all_items}):")
    lines += [
        f"- [{i.kind}] {i.title or '(untitled)'} · id {i.id} · version {i.version} · "
        f"{i.slides} slides"
        for i in found_items
    ]
    if all_items > LIST_LIMIT or all_sets > LIST_LIMIT:
        lines.append(f"Only the first {LIST_LIMIT} of each are listed: search to narrow it.")
    data = {
        "workspace": {"id": str(ws.id), "name": ws.name, "kind": ws.kind},
        "sets": [
            {"id": str(s.id), "title": s.title, "version": s.version, "items": s.items}
            for s in found_sets
        ],
        "items": [
            {
                "id": str(i.id),
                "kind": i.kind,
                "title": i.title,
                "version": i.version,
                "slides": i.slides,
            }
            for i in found_items
        ],
    }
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
    keys = section_keys(shown.content.get("slides") or [])
    text = (
        f'[{shown.kind}] "{shown.title}" · id {shown.id} · version {shown.version}\n'
        f"Section keys: {', '.join(keys) or 'none'}\n"
        f"Slides in words:\n{_report_text(report)}\n{note}\n"
        f"Preview link (read-only, no account, valid one hour): {url}\n"
        f"The item in full:\n{json.dumps(full, ensure_ascii=False)}"
    )
    data = {
        "item": full,
        "section_keys": keys,
        "slides": report,
        "warnings_note": note,
        "preview_url": url,
    }
    return Reply(text, data)


def _view_set(ctx: Context, s: Set) -> Reply:
    detail = sets.detail(ctx.db, s)
    expires = _link_expiry()
    for shown in detail.items:
        shown.content = links.signed(shown.content, s.workspace_id, expires)
    by_id = {i.id: i for i in detail.items}
    url = preview.url("set", s.id)
    parts = [
        f'Set "{detail.title}" · id {detail.id} · version {detail.version} · '
        f"{len(detail.entries)} items" + (" · live now" if detail.live else "")
    ]
    entries = []
    for n, entry in enumerate(detail.entries, start=1):
        item = by_id[entry.item_id]
        report = _slides_report(ctx.access, item.kind, item.content)
        head = f'{n}. [{item.kind}] "{item.title}" · id {item.id} · version {item.version}'
        keys = section_keys(item.content.get("slides") or [])
        head += f" · section keys {', '.join(keys) or 'none'}"
        if entry.arrangement:
            head += f" · arrangement {', '.join(entry.arrangement)}"
        if entry.hidden_sections:
            head += f" · hidden {', '.join(entry.hidden_sections)}"
        parts.append(head)
        parts.append(_report_text(report))
        entries.append({**entry.model_dump(mode="json"), "section_keys": keys, "slides": report})
    note = layout.note()
    parts.append(note)
    parts.append(f"Preview link (read-only, no account, valid one hour): {url}")
    full = detail.model_dump(mode="json")
    order = {str(e.item_id): i for i, e in enumerate(detail.entries)}
    full["items"].sort(key=lambda i: order.get(i["id"], len(order)))
    parts.append(f"The set in full:\n{json.dumps(full, ensure_ascii=False)}")
    data = {"set": full, "entries": entries, "warnings_note": note, "preview_url": url}
    return Reply("\n".join(parts), data)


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
    return _view_set(ctx, _set_in_workspace(ctx, args.id))


def _writable(kind: str) -> None:
    if kind not in WRITABLE:
        raise ToolError(
            "An Agent can read a media item and add it to a set, but can't create, change or "
            "delete one: it would need pictures uploaded in the app.",
            "forbidden",
            "kind",
        )


def _new_content(
    ctx: Context,
    kind: str,
    content: dict[str, Any] | None,
    scripture: ScriptureArgs | None,
    current: dict[str, Any] | None,
) -> tuple[dict[str, Any], str | None]:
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
    return content, None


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
    return _item_reply(ctx, shown, "Created")


def _not_live_item(ctx: Context, item: Item) -> list[Set]:
    used = sets.sets_using(ctx.db, item.id)
    live = [s for s in used if sets.active_session(ctx.db, s.id) is not None]
    if live:
        raise ToolError(
            f'This item is in "{live[0].title}", which is being presented right now. '
            "It can be changed once that Live session ends.",
            "conflict",
            "id",
            log_message="The item is in a live set",
        )
    return used


def run_update_item(ctx: Context, args: UpdateItemArgs) -> Reply:
    item = _item_in_workspace(ctx, args.id)
    _writable(item.kind)
    _not_live_item(ctx, item)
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
                f"{error.message.split('. Your copy')[0]}. It is now version {item.version}: "
                "view it again and redo your change on that version."
            )
            error.log_message = error.message
        raise error from exc
    reply = _item_reply(ctx, shown, "Saved")
    reply.text += f"\n{changes.said(kept)}"
    return reply


def run_delete_item(ctx: Context, args: IdArgs) -> Reply:
    item = _item_in_workspace(ctx, args.id)
    _writable(item.kind)
    title = item.title
    used = _not_live_item(ctx, item)
    items.delete(ctx.db, ctx.access.user, item.id)
    text = f'Moved "{title}" to Recently deleted. Your person can restore it there for 30 days.'
    if used:
        text += f" It was in {len(used)} sets, which no longer show it: " + ", ".join(
            f'"{s.title}" ({s.id})' for s in used
        )
    return Reply(
        text,
        {"id": str(args.id), "deleted": True, "was_in_sets": [str(s.id) for s in used]},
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


def _set_reply(shown: SetOut, verb: str) -> Reply:
    return Reply(
        f'{verb} set "{shown.title}" (id {shown.id}, version {shown.version}) with '
        f"{len(shown.entries)} items. Call view with this id to check every slide and get a "
        "Preview link.",
        {
            "id": str(shown.id),
            "title": shown.title,
            "version": shown.version,
            "items": [str(e.item_id) for e in shown.entries],
        },
    )


def run_create_set(ctx: Context, args: CreateSetArgs) -> Reply:
    title = _title(args.title, "set")
    entries = _entries(ctx, args.items)
    shown = sets.create(ctx.db, ctx.access, title, entries, None)
    return _set_reply(shown, "Created")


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
                f"{error.message.split('. Your copy')[0]}. It is now version {current.version}: "
                "view it again and redo your change on that version."
            )
            error.log_message = error.message
        raise error from exc
    reply = _set_reply(shown, "Saved")
    reply.text += f" {changes.said(kept)}"
    return reply


def run_delete_set(ctx: Context, args: IdArgs) -> Reply:
    s = _set_in_workspace(ctx, args.id)
    _not_live_set(ctx, s, "deleted")
    title = s.title
    sets.delete(ctx.db, ctx.access.user, s.id)
    return Reply(
        f'Moved set "{title}" to Recently deleted. Its items stay. Your person can restore the '
        "set there for 30 days.",
        {"id": str(args.id), "deleted": True},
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

SCHEMAS: dict[str, dict[str, Any]] = {
    "guide": {
        "type": "object",
        "properties": {"topic": {"type": "string", "enum": list(guide.TOPICS)}},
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
        "properties": {"title": TITLE_FIELD, "items": ENTRIES_FIELD},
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
            "Item's or Set's id, return it in full, each Slide in words, each Item's section "
            "keys, estimated layout warnings and a Preview link that shows the real Slides for "
            "one hour.",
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
            "arrangement or hidden sections.",
            CreateSetArgs,
            run_create_set,
        ),
        Tool(
            "update_set",
            "Update set",
            "Change a Set's title or its whole list of Items, carrying the version you read.",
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
