import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.access import Access
from app.errors import bad_request
from app.features.items import content as content_defs
from app.features.items import service as items
from app.features.items.content.base import Slide
from app.features.items.models import Item
from app.features.sets import service as sets
from app.features.sets.models import Set
from app.features.sets.schemas import EntryIn
from app.models_common import utcnow

FILE_FORMAT = "openworship"
FILE_VERSION = 1
SLIDE_KEYS = set(Slide.model_fields)


def export(db: Session, access: Access, item_ids: list[uuid.UUID] | None) -> dict[str, Any]:
    all_items = items.list_items(db, access)
    chosen = [i for i in all_items if item_ids is None or i.id in item_ids]
    out_sets = [] if item_ids is not None else sets.list_sets(db, access)
    return {
        "format": FILE_FORMAT,
        "version": FILE_VERSION,
        "exported_at": utcnow().isoformat(),
        "items": [
            {"id": str(i.id), "kind": i.kind, "title": i.title, "content": i.content}
            for i in chosen
        ],
        "sets": [
            {
                "id": str(s.id),
                "title": s.title,
                "entries": [
                    {
                        "item_id": str(e.item_id),
                        "arrangement": e.arrangement,
                        "hidden_sections": e.hidden_sections,
                    }
                    for e in s.entries
                ],
            }
            for s in out_sets
        ],
    }


def _as_uuid(raw: Any) -> uuid.UUID:
    try:
        return uuid.UUID(str(raw))
    except ValueError:
        return uuid.uuid5(uuid.NAMESPACE_URL, f"phyto:{raw}")


def _phyto_kind(raw: dict[str, Any]) -> str:
    kind = raw.get("kind")
    if kind in ("song", "scripture", "media", "message"):
        return kind
    slide_kinds = {s.get("kind") for s in raw.get("slides") or [] if isinstance(s, dict)}
    if slide_kinds <= {"lyric", "blank"}:
        return "song"
    if slide_kinds <= {"scripture", "blank"}:
        return "scripture"
    if slide_kinds <= {"image", "video", "blank"}:
        return "media"
    return "message"


def _fit(kind: str, raw: dict[str, Any]) -> dict[str, Any]:
    model, _ = content_defs.DEFINITIONS[kind]
    keys = set(model.model_fields)
    doc = {k: v for k, v in raw.items() if k in keys and v is not None}
    doc["slides"] = [
        {k: v for k, v in s.items() if k in SLIDE_KEYS and v is not None}
        for s in raw.get("slides") or []
        if isinstance(s, dict)
    ]
    for s in doc["slides"]:
        s["id"] = str(s.get("id") or uuid.uuid4())
    return doc


def _read(file: dict[str, Any]) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    if file.get("format") == FILE_FORMAT:
        if not isinstance(file.get("version"), int) or file["version"] > FILE_VERSION:
            raise bad_request("This file was made by a newer version of OpenWorship.")
        return list(file.get("items") or []), list(file.get("sets") or [])
    version = file.get("version")
    if not isinstance(version, int) or version < 1:
        raise bad_request("This isn't an OpenWorship or phyto file.")
    floor = file.get("min_reader_version", version)
    if isinstance(floor, int) and floor > 2:
        raise bad_request("This phyto file is newer than OpenWorship can read.")
    out_items = []
    for raw in file.get("sets") or []:
        if not isinstance(raw, dict):
            continue
        kind = _phyto_kind(raw)
        out_items.append(
            {
                "id": raw.get("id"),
                "kind": kind,
                "title": raw.get("name") or "",
                "content": _fit(kind, raw),
            }
        )
    out_sets = []
    if version >= 2:
        for raw in file.get("gatherings") or []:
            if not isinstance(raw, dict):
                continue
            out_sets.append(
                {
                    "id": raw.get("id"),
                    "title": raw.get("name") or "",
                    "entries": [{"item_id": sid} for sid in raw.get("setIds") or []],
                }
            )
    return out_items, out_sets


@contextmanager
def _one_transaction(db: Session) -> Iterator[None]:
    commit = db.commit
    db.commit = db.flush
    try:
        yield
    except BaseException:
        db.commit = commit
        db.rollback()
        raise
    db.commit = commit
    db.commit()


def import_file(db: Session, access: Access, file: dict[str, Any], mode: str) -> dict[str, Any]:
    raw_items, raw_sets = _read(file)
    with _one_transaction(db):
        return _import(db, access, raw_items, raw_sets, mode)


def _try(db: Session, fn):
    point = db.begin_nested()
    try:
        out = fn()
        point.commit()
        return out
    except Exception:
        point.rollback()
        return None


def _import(
    db: Session,
    access: Access,
    raw_items: list[dict[str, Any]],
    raw_sets: list[dict[str, Any]],
    mode: str,
) -> dict[str, Any]:
    if mode == "replace":
        now = utcnow()
        for i in db.scalars(
            select(Item).where(Item.workspace_id == access.workspace.id, Item.deleted_at.is_(None))
        ):
            i.deleted_at = now
        for s in db.scalars(
            select(Set).where(Set.workspace_id == access.workspace.id, Set.deleted_at.is_(None))
        ):
            sets.delete(db, access.user, s.id)
        db.flush()
    id_map: dict[str, uuid.UUID] = {}
    skipped: list[str] = []
    n_items = 0
    for raw in raw_items:
        kind = raw.get("kind")
        title = str(raw.get("title") or "")
        if kind not in content_defs.DEFINITIONS:
            skipped.append(title or "(untitled)")
            continue
        wanted = _as_uuid(raw.get("id") or uuid.uuid4())
        existing = db.get(Item, wanted)
        if (
            existing is not None
            and existing.workspace_id == access.workspace.id
            and existing.deleted_at is None
        ):
            id_map[str(raw.get("id"))] = existing.id
            try:
                items.save(
                    db, access.user, existing.id, title, raw.get("content") or {}, existing.version
                )
                n_items += 1
            except Exception:
                db.rollback()
                skipped.append(title or "(untitled)")
            continue
        new_id = wanted if existing is None else uuid.uuid4()
        try:
            created = items.create(db, access, kind, title, raw.get("content") or {}, new_id)
        except Exception:
            db.rollback()
            skipped.append(title or "(untitled)")
            continue
        id_map[str(raw.get("id"))] = created.id
        n_items += 1
    n_sets = 0
    for raw in raw_sets:
        entries = [
            EntryIn(
                item_id=id_map[str(e.get("item_id"))],
                arrangement=e.get("arrangement"),
                hidden_sections=e.get("hidden_sections"),
            )
            for e in raw.get("entries") or []
            if isinstance(e, dict) and str(e.get("item_id")) in id_map
        ]
        wanted = _as_uuid(raw.get("id") or uuid.uuid4())
        existing = db.get(Set, wanted)
        title = str(raw.get("title") or "")
        if (
            existing is not None
            and existing.workspace_id == access.workspace.id
            and existing.deleted_at is None
        ):
            sets.save(db, access.user, existing.id, title, entries, existing.version)
        else:
            sets.create(db, access, title, entries, wanted if existing is None else None)
        n_sets += 1
    return {"items": n_items, "sets": n_sets, "skipped": skipped}


def stamp() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%d")
