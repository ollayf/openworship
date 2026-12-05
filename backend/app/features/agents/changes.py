import copy
import json
import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from fastapi import HTTPException
from sqlalchemy import and_, delete, or_, select
from sqlalchemy.orm import Session, defer

from app.access import Access, membership
from app.errors import bad_request, not_found
from app.features.agents import keys
from app.features.agents.models import AgentChange, AgentKey
from app.features.agents.schemas import AgentChangeOut
from app.features.items import service as items
from app.features.items.models import Item
from app.features.sets import service as sets
from app.features.sets.models import Set, SetLink
from app.features.sets.schemas import EntryIn
from app.features.workspaces.models import Membership, User, Workspace
from app.models_common import utcnow
from app.settings import get_settings

KEEP_DAYS = 30
KEEP_PER_TARGET = 20
MAX_BEFORE_BYTES = 2 * 1024 * 1024
PAGE = 50
MAX_PAGE = 200
GONE_PERSON = "Someone who left"
KEPT = (
    f"The previous version is kept for {KEEP_DAYS} days: your person can undo this change in "
    "Settings, Agent access."
)
NOT_KEPT = (
    "The previous version was too large to keep, so your person cannot undo this change in "
    "Settings, Agent access."
)


def _cutoff() -> datetime:
    return utcnow() - timedelta(days=KEEP_DAYS)


def _make_room(db: Session, kind: str, target_id: uuid.UUID, action: str = "changed") -> None:
    older = db.scalars(
        select(AgentChange.id)
        .where(
            AgentChange.target_kind == kind,
            AgentChange.target_id == target_id,
            AgentChange.action == action,
        )
        .order_by(AgentChange.created_at.desc(), AgentChange.id)
    ).all()
    dropped = older[KEEP_PER_TARGET - 2 : -1]
    if dropped:
        db.execute(delete(AgentChange).where(AgentChange.id.in_(dropped)))


def _keep(
    db: Session,
    access: Access,
    key: AgentKey,
    kind: str,
    target: Item | Set,
    before: dict[str, Any],
) -> bool:
    if len(json.dumps(before, ensure_ascii=False).encode()) > MAX_BEFORE_BYTES:
        return False
    _make_room(db, kind, target.id)
    db.add(
        AgentChange(
            workspace_id=access.workspace.id,
            user_id=access.user.id,
            agent_key_id=key.id,
            target_kind=kind,
            target_id=target.id,
            name_before=target.title,
            before=before,
            version_after=target.version + 1,
        )
    )
    return True


def keep_item(db: Session, access: Access, key: AgentKey, item: Item) -> bool:
    before = {"kind": item.kind, "title": item.title, "content": copy.deepcopy(item.content)}
    return _keep(db, access, key, "item", item, before)


def keep_set(db: Session, access: Access, key: AgentKey, s: Set) -> bool:
    shown = sets.entries_of(db, s.id)
    present = items.by_ids(db, s.workspace_id, [e.item_id for e in shown])
    entries = [
        {
            "item_id": str(e.item_id),
            "arrangement": e.arrangement,
            "hidden_sections": e.hidden_sections,
        }
        for e in shown
        if e.item_id in present
    ]
    return _keep(db, access, key, "set", s, {"title": s.title, "entries": entries})


def note(
    db: Session,
    access: Access,
    key: AgentKey,
    kind: str,
    target_id: uuid.UUID,
    title: str,
    version: int,
    action: str,
    before: dict[str, Any] | None = None,
) -> None:
    _make_room(db, kind, target_id, action)
    db.add(
        AgentChange(
            workspace_id=access.workspace.id,
            user_id=access.user.id,
            agent_key_id=key.id,
            target_kind=kind,
            action=action,
            target_id=target_id,
            name_before=title,
            before=before or {},
            version_after=version,
        )
    )
    db.commit()


def said(kept: bool) -> str:
    return KEPT if kept else NOT_KEPT


@dataclass(frozen=True)
class Found:
    title: str
    deleted_at: datetime | None


def _found(db: Session, changes: Sequence[AgentChange]) -> dict[tuple[str, uuid.UUID], Found]:
    found: dict[tuple[str, uuid.UUID], Found] = {}
    for kind, model in (("item", Item), ("set", Set)):
        wanted = {c.target_id: c.workspace_id for c in changes if c.target_kind == kind}
        if not wanted:
            continue
        rows = db.execute(
            select(model.id, model.workspace_id, model.title, model.deleted_at).where(
                model.id.in_(list(wanted))
            )
        )
        for target_id, workspace_id, title, deleted_at in rows:
            if wanted[target_id] == workspace_id:
                found[(kind, target_id)] = Found(title, deleted_at)
    return found


def _state(target: Found | None) -> str:
    if target is None:
        return "gone"
    if target.deleted_at is None:
        return "present"
    kept = timedelta(days=get_settings().trash_days)
    return "deleted" if target.deleted_at >= utcnow() - kept else "gone"


def _links_still_on(db: Session, changes: Sequence[AgentChange]) -> set[uuid.UUID]:
    switched = [c.id for c in changes if c.action == "link_on"]
    if not switched:
        return set()
    rows = db.execute(
        select(AgentChange.id)
        .join(SetLink, SetLink.set_id == AgentChange.target_id)
        .where(
            AgentChange.id.in_(switched),
            SetLink.code == AgentChange.before["code"].astext,
        )
    )
    return set(rows.scalars())


def _out(
    change: AgentChange,
    ws: Workspace,
    person: User | None,
    key_name: str | None,
    target: Found | None,
    viewer: User,
    link_on: bool = False,
) -> AgentChangeOut:
    return AgentChangeOut(
        id=change.id,
        workspace_id=ws.id,
        workspace_name=ws.name,
        workspace_kind=ws.kind,
        target_kind=change.target_kind,
        action=change.action,
        target_id=change.target_id,
        target_state=_state(target),
        name=target.title if target is not None else change.name_before,
        name_before=change.name_before,
        key_name=keys.clean_name(key_name or ""),
        person_name=keys.person_name(person) if person is not None else GONE_PERSON,
        mine=change.user_id == viewer.id,
        created_at=change.created_at,
        undone_at=change.undone_at,
        set_link_on=link_on,
    )


def _visible(user: User):
    return (
        select(AgentChange, Workspace, User, AgentKey.name)
        .options(defer(AgentChange.before))
        .join(Workspace, Workspace.id == AgentChange.workspace_id)
        .join(
            Membership,
            and_(
                Membership.workspace_id == AgentChange.workspace_id,
                Membership.user_id == user.id,
            ),
        )
        .outerjoin(User, User.id == AgentChange.user_id)
        .outerjoin(AgentKey, AgentKey.id == AgentChange.agent_key_id)
        .where(
            AgentChange.created_at >= _cutoff(),
            Workspace.deleted_at.is_(None),
            or_(
                AgentChange.user_id == user.id,
                and_(Workspace.kind == "group", Membership.role == "owner"),
            ),
        )
    )


def recent(
    db: Session,
    user: User,
    workspace_id: uuid.UUID | None = None,
    before: datetime | None = None,
    limit: int = PAGE,
    last_id: uuid.UUID | None = None,
) -> list[AgentChangeOut]:
    stmt = _visible(user)
    if workspace_id is not None:
        membership(db, user, workspace_id)
        stmt = stmt.where(AgentChange.workspace_id == workspace_id)
    if before is not None and last_id is not None:
        stmt = stmt.where(
            or_(
                AgentChange.created_at < before,
                and_(AgentChange.created_at == before, AgentChange.id > last_id),
            )
        )
    elif before is not None:
        stmt = stmt.where(AgentChange.created_at < before)
    rows = db.execute(
        stmt.order_by(AgentChange.created_at.desc(), AgentChange.id).limit(
            max(1, min(limit, MAX_PAGE))
        )
    ).all()
    listed = [c for c, _, _, _ in rows]
    found = _found(db, listed)
    still_on = _links_still_on(db, listed)
    return [
        _out(c, ws, person, name, found.get((c.target_kind, c.target_id)), user, c.id in still_on)
        for c, ws, person, name in rows
    ]


def _wanted_items(change: AgentChange) -> list[uuid.UUID]:
    return [uuid.UUID(e["item_id"]) for e in change.before["entries"]]


def _missing_items(db: Session, change: AgentChange, target: Set) -> int:
    wanted = set(_wanted_items(change))
    return len(wanted) - len(items.by_ids(db, target.workspace_id, list(wanted)))


def _is_live(db: Session, target: Item | Set) -> bool:
    using = [target] if isinstance(target, Set) else sets.sets_using(db, target.id)
    return any(sets.active_session(db, s.id) is not None for s in using)


def _ask_first(what: str, changed: bool, live: bool) -> HTTPException:
    now_live = (
        "This set is live on a Screen right now"
        if what == "set"
        else "This item is in a set that is live on a Screen right now"
    )
    again = "was changed again after the Agent's change"
    if live and changed:
        message = f"{now_live}, and it {again}"
    elif live:
        message = now_live
    else:
        message = f"This {what} {again}"
    return HTTPException(409, {"message": message, "changed": changed, "live": live})


def _put_back(db: Session, user: User, change: AgentChange, target: Item | Set) -> None:
    before = change.before
    if isinstance(target, Item):
        items.save(
            db,
            user,
            target.id,
            before["title"],
            before["content"],
            target.version,
            before["kind"],
        )
        return
    present = items.by_ids(db, target.workspace_id, _wanted_items(change))
    entries = [
        EntryIn(
            item_id=uuid.UUID(e["item_id"]),
            arrangement=e["arrangement"],
            hidden_sections=e["hidden_sections"],
        )
        for e in before["entries"]
        if uuid.UUID(e["item_id"]) in present
    ]
    sets.save(db, user, target.id, before["title"], entries, target.version)


def _restore(
    db: Session,
    user: User,
    change: AgentChange,
    ws: Workspace,
    person: User | None,
    key_name: str | None,
    state: str,
    target: Item | Set | None,
) -> AgentChangeOut:
    what = change.target_kind
    if target is None or state == "gone":
        raise not_found(f"This {what} is no longer in Recently deleted, so it can't be restored")
    if state == "present":
        raise bad_request(f"This {what} has already been restored")
    change.undone_at = utcnow()
    try:
        if isinstance(target, Item):
            items.restore(db, user, target.id)
        else:
            sets.restore(db, user, target.id)
    except Exception:
        db.rollback()
        raise
    db.refresh(target)
    return _out(change, ws, person, key_name, Found(target.title, target.deleted_at), user)


def undo(db: Session, user: User, change_id: uuid.UUID, force: bool = False) -> AgentChangeOut:
    row = db.execute(_visible(user).where(AgentChange.id == change_id)).first()
    if row is None:
        raise not_found("Change not found")
    change, ws, person, key_name = row
    if change.undone_at is not None:
        raise bad_request("This change has already been undone")
    what = change.target_kind
    if change.action == "made":
        raise bad_request(f"An Agent making this {what} has nothing to undo")
    if change.action in ("link_on", "link_off"):
        raise bad_request(
            "An Agent switching a Set link on or off has nothing to undo: switch the Set link "
            "off or on instead"
        )
    state = _state(_found(db, [change]).get((what, change.target_id)))
    target = db.get(Item if what == "item" else Set, change.target_id)
    if change.action == "deleted":
        return _restore(db, user, change, ws, person, key_name, state, target)
    if target is None or state == "gone":
        raise not_found(f"This {what} no longer exists, so the change can't be undone")
    if state == "deleted":
        raise bad_request(
            f"This {what} is in Recently deleted. Restore it first, then undo the change."
        )
    if not force:
        missing = _missing_items(db, change, target) if isinstance(target, Set) else 0
        if missing:
            raise bad_request(
                "1 of this set's items is in Recently deleted or no longer exists. "
                "Restore it first, then undo the change."
                if missing == 1
                else f"{missing} of this set's items are in Recently deleted or no longer exist. "
                "Restore them first, then undo the change."
            )
        changed = target.version != change.version_after
        live = _is_live(db, target)
        if changed or live:
            raise _ask_first(what, changed, live)
    change.undone_at = utcnow()
    try:
        _put_back(db, user, change, target)
    except Exception:
        db.rollback()
        raise
    return _out(change, ws, person, key_name, Found(target.title, target.deleted_at), user)


def purge(db: Session) -> int:
    return db.execute(delete(AgentChange).where(AgentChange.created_at < _cutoff())).rowcount
