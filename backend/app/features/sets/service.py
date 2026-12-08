import uuid
from collections.abc import Sequence
from datetime import timedelta

from sqlalchemy import Row, exists, func, select
from sqlalchemy import delete as sql_delete
from sqlalchemy.orm import Session

from app.access import Access, membership
from app.codes import long_code
from app.errors import bad_request, conflict, not_found
from app.features.items import service as items
from app.features.items.models import Item
from app.features.live.models import LiveSession
from app.features.sets.models import Set, SetEntry, SetLink
from app.features.sets.schemas import (
    EntryIn,
    EntryOut,
    LiveSummary,
    SetDetail,
    SetLinkOut,
    SetOut,
)
from app.features.workspaces.models import User
from app.models_common import utcnow
from app.settings import get_settings


def screen_url(code: str) -> str:
    return f"{get_settings().public_origin}/screen/{code}"


def follow_url(code: str) -> str:
    return f"{get_settings().public_origin}/follow/{code}"


def active_session(db: Session, set_id: uuid.UUID) -> LiveSession | None:
    session = db.scalar(
        select(LiveSession).where(LiveSession.set_id == set_id, LiveSession.ended_at.is_(None))
    )
    if session is None:
        return None
    idle = timedelta(hours=get_settings().live_idle_hours)
    if session.last_change_at < utcnow() - idle:
        session.ended_at = session.last_change_at + idle
        db.commit()
        return None
    return session


def entries_of(db: Session, set_id: uuid.UUID, live_only: bool = True) -> list[SetEntry]:
    return list(
        db.scalars(select(SetEntry).where(SetEntry.set_id == set_id).order_by(SetEntry.position))
    )


def out(db: Session, s: Set) -> SetOut:
    entries = entries_of(db, s.id)
    present = items.by_ids(db, s.workspace_id, [e.item_id for e in entries])
    session = active_session(db, s.id)
    link = db.get(SetLink, s.id)
    return SetOut(
        id=s.id,
        workspace_id=s.workspace_id,
        title=s.title,
        version=s.version,
        entries=[
            EntryOut(
                id=e.id,
                item_id=e.item_id,
                position=e.position,
                arrangement=e.arrangement,
                hidden_sections=e.hidden_sections,
            )
            for e in entries
            if e.item_id in present
        ],
        live=LiveSummary(
            id=session.id,
            screen_code=session.screen_code,
            screen_url=screen_url(session.screen_code),
            join_url=f"{get_settings().public_origin}/live/{session.join_code}",
            started_at=session.started_at,
            operator_id=session.operator_id,
        )
        if session
        else None,
        link=SetLinkOut(code=link.code, url=follow_url(link.code)) if link else None,
        created_by=s.created_by,
        added_by=s.adder.shown_name if s.adder else None,
        created_at=s.created_at,
        updated_at=s.updated_at,
        deleted_at=s.deleted_at,
    )


def detail(db: Session, s: Set) -> SetDetail:
    base = out(db, s)
    present = items.by_ids(db, s.workspace_id, [e.item_id for e in base.entries])
    return SetDetail(**base.model_dump(), items=[items.out(i) for i in present.values()])


def list_sets(db: Session, access: Access) -> list[SetOut]:
    rows = db.scalars(
        select(Set)
        .where(Set.workspace_id == access.workspace.id, Set.deleted_at.is_(None))
        .order_by(Set.created_at.desc())
    )
    return [out(db, s) for s in rows]


def summaries(db: Session, access: Access, q: str | None, limit: int) -> tuple[Sequence[Row], int]:
    where = [Set.workspace_id == access.workspace.id, Set.deleted_at.is_(None)]
    if q and q.strip():
        where.append(func.lower(Set.title).contains(q.strip().lower(), autoescape=True))
    entries = (
        select(func.count())
        .select_from(SetEntry)
        .join(Item, Item.id == SetEntry.item_id)
        .where(SetEntry.set_id == Set.id, Item.deleted_at.is_(None))
        .correlate(Set)
        .scalar_subquery()
    )
    idle = utcnow() - timedelta(hours=get_settings().live_idle_hours)
    live = exists().where(
        LiveSession.set_id == Set.id,
        LiveSession.ended_at.is_(None),
        LiveSession.last_change_at >= idle,
    )
    rows = db.execute(
        select(
            Set.id,
            Set.title,
            Set.version,
            entries.label("items"),
            live.label("live"),
            exists().where(SetLink.set_id == Set.id).label("linked"),
        )
        .where(*where)
        .order_by(Set.created_at.desc())
        .limit(limit)
    ).all()
    total = db.scalar(select(func.count()).select_from(Set).where(*where)) or 0
    return rows, total


def _write_entries(db: Session, s: Set, entries: list[EntryIn]) -> None:
    present = items.by_ids(db, s.workspace_id, [e.item_id for e in entries])
    missing = [str(e.item_id) for e in entries if e.item_id not in present]
    if missing:
        raise bad_request("An item in this set isn't in this workspace")
    seen: set[uuid.UUID] = set()
    db.execute(sql_delete(SetEntry).where(SetEntry.set_id == s.id))
    db.flush()
    for pos, e in enumerate(entries):
        entry_id = e.id if e.id and e.id not in seen else uuid.uuid4()
        seen.add(entry_id)
        db.add(
            SetEntry(
                id=entry_id,
                workspace_id=s.workspace_id,
                set_id=s.id,
                item_id=e.item_id,
                position=pos,
                arrangement=e.arrangement,
                hidden_sections=e.hidden_sections,
            )
        )


def create(
    db: Session, access: Access, title: str, entries: list[EntryIn], set_id: uuid.UUID | None
) -> SetOut:
    if set_id is not None and db.get(Set, set_id) is not None:
        raise conflict("A set with this id already exists")
    now = utcnow()
    s = Set(
        id=set_id or uuid.uuid4(),
        workspace_id=access.workspace.id,
        title=title,
        version=1,
        created_by=access.user.id,
        updated_by=access.user.id,
        created_at=now,
        updated_at=now,
    )
    db.add(s)
    db.flush()
    _write_entries(db, s, entries)
    db.commit()
    db.refresh(s)
    return out(db, s)


def load(db: Session, user: User, set_id: uuid.UUID, deleted: bool = False) -> tuple[Set, Access]:
    s = db.get(Set, set_id)
    if s is None or (s.deleted_at is not None and not deleted):
        raise not_found("Set not found")
    return s, membership(db, user, s.workspace_id)


def save(
    db: Session, user: User, set_id: uuid.UUID, title: str, entries: list[EntryIn], version: int
) -> SetOut:
    s, access = load(db, user, set_id)
    db.refresh(s, with_for_update=True)
    if s.deleted_at is not None:
        raise not_found("Set not found")
    if version != s.version:
        raise conflict(
            "Someone else changed this set since you opened it. Your copy has been refreshed.",
            out(db, s).model_dump(mode="json"),
        )
    s.title = title
    _write_entries(db, s, entries)
    s.version += 1
    s.updated_by = access.user.id
    s.updated_at = utcnow()
    db.commit()
    db.refresh(s)
    from app.features.live import service as live

    live.content_changed_for_set(db, s.id)
    return out(db, s)


def delete(db: Session, user: User, set_id: uuid.UUID) -> None:
    s, _ = load(db, user, set_id)
    from app.features.live import service as live

    live.end_for_set(db, s.id)
    s.deleted_at = utcnow()
    db.commit()


def restore(db: Session, user: User, set_id: uuid.UUID) -> SetOut:
    s, _ = load(db, user, set_id, deleted=True)
    if s.deleted_at is not None:
        if s.deleted_at < utcnow() - timedelta(days=get_settings().trash_days):
            raise not_found("Set not found")
        s.deleted_at = None
        s.version += 1
        db.commit()
        db.refresh(s)
    return out(db, s)


def deleted_sets(db: Session, access: Access) -> list[SetOut]:
    since = utcnow() - timedelta(days=get_settings().trash_days)
    rows = db.scalars(
        select(Set)
        .where(
            Set.workspace_id == access.workspace.id,
            Set.deleted_at.is_not(None),
            Set.deleted_at >= since,
        )
        .order_by(Set.deleted_at.desc())
    )
    return [out(db, s) for s in rows]


def link_on(db: Session, user: User, set_id: uuid.UUID, replace: bool) -> SetLinkOut:
    s, access = load(db, user, set_id)
    link = db.get(SetLink, s.id)
    if link is None:
        link = SetLink(set_id=s.id, code=long_code(), created_by=access.user.id)
        db.add(link)
    elif replace:
        link.code = long_code()
        link.created_by = access.user.id
    db.commit()
    return SetLinkOut(code=link.code, url=follow_url(link.code))


def link_off(db: Session, user: User, set_id: uuid.UUID) -> None:
    s, _ = load(db, user, set_id)
    link = db.get(SetLink, s.id)
    if link is not None:
        from app.features.live import service as live

        live.publish_follow(db, s.id, "ended", {})
        db.delete(link)
        db.commit()


def sets_using(db: Session, item_id: uuid.UUID) -> list[Set]:
    return list(
        db.scalars(
            select(Set)
            .join(SetEntry, SetEntry.set_id == Set.id)
            .where(SetEntry.item_id == item_id, Set.deleted_at.is_(None))
            .distinct()
            .order_by(Set.title)
        )
    )
