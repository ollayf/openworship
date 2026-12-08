import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.adapters import get_live_channel
from app.errors import not_found
from app.features.items.models import Item
from app.features.items.service import by_ids
from app.features.live.models import LiveSession
from app.features.live.schemas import LiveState
from app.features.live.service import follow_topic, join_topic, screen_topic
from app.features.media import links
from app.features.public import preview as preview_links
from app.features.public.schemas import (
    FollowView,
    PreviewView,
    PublicEntry,
    PublicItem,
    PublicLive,
    PublicSet,
    ScreenView,
    SessionView,
)
from app.features.sets.models import Set, SetLink
from app.features.sets.service import active_session, entries_of
from app.features.workspaces.models import Workspace

PUBLIC_SETTINGS = {
    "background",
    "songTemplate",
    "scriptureTemplate",
    "fadeMs",
    "multiLanguage",
    "language",
    "language2",
    "arrangements",
}


def _public_settings(db: Session, workspace_id: uuid.UUID) -> dict[str, Any]:
    ws = db.get(Workspace, workspace_id)
    return {k: v for k, v in ((ws.settings if ws else {}) or {}).items() if k in PUBLIC_SETTINGS}


def _public_set(db: Session, s: Set, expires: int | None = None) -> PublicSet:
    entries = entries_of(db, s.id)
    present = by_ids(db, s.workspace_id, [e.item_id for e in entries])
    settings = _public_settings(db, s.workspace_id)
    return PublicSet(
        id=s.id,
        title=s.title,
        entries=[
            PublicEntry(
                id=e.id,
                item_id=e.item_id,
                arrangement=e.arrangement,
                hidden_sections=e.hidden_sections,
            )
            for e in entries
            if e.item_id in present
        ],
        items=[
            PublicItem(
                id=i.id,
                kind=i.kind,
                title=i.title,
                content=links.signed(i.content, s.workspace_id, expires),
            )
            for i in present.values()
        ],
        settings=links.signed(settings, s.workspace_id, expires),
    )


def screen(db: Session, code: str) -> ScreenView:
    session = db.scalar(select(LiveSession).where(LiveSession.screen_code == code))
    if session is None or session.ended_at is not None:
        raise not_found("This screen link has ended")
    if active_session(db, session.set_id) is None:
        raise not_found("This screen link has ended")
    s = db.get(Set, session.set_id)
    if s is None or s.deleted_at is not None:
        raise not_found("This screen link has ended")
    _live_workspace(db, s.workspace_id, "set")
    return ScreenView(
        set=_public_set(db, s),
        live=PublicLive(seq=session.seq, state=LiveState.model_validate(session.state or {})),
        channel=get_live_channel().listener_access(screen_topic(code)),
    )


def follow(db: Session, code: str) -> FollowView:
    link = db.scalar(select(SetLink).where(SetLink.code == code))
    if link is None:
        raise not_found("This set link is switched off")
    s = db.get(Set, link.set_id)
    if s is None or s.deleted_at is not None:
        raise not_found("This set link is switched off")
    _live_workspace(db, s.workspace_id, "set")
    session = active_session(db, s.id)
    return FollowView(
        set=_public_set(db, s),
        live=PublicLive(seq=session.seq, state=LiveState.model_validate(session.state or {}))
        if session
        else None,
        channel=get_live_channel().listener_access(follow_topic(code)),
    )


def session(db: Session, code: str) -> SessionView:
    live = db.scalar(select(LiveSession).where(LiveSession.join_code == code))
    if live is None or live.ended_at is not None or active_session(db, live.set_id) is None:
        raise not_found("This session has ended")
    s = db.get(Set, live.set_id)
    if s is None or s.deleted_at is not None:
        raise not_found("This session has ended")
    _live_workspace(db, s.workspace_id, "set")
    return SessionView(
        set=_public_set(db, s),
        live=PublicLive(seq=live.seq, state=LiveState.model_validate(live.state or {})),
        channel=get_live_channel().listener_access(join_topic(code)),
    )


def _live_workspace(db: Session, workspace_id: uuid.UUID, what: str) -> None:
    ws = db.get(Workspace, workspace_id)
    if ws is None or ws.deleted_at is not None:
        raise not_found(f"This {what} has been deleted")


def preview(db: Session, token: str) -> PreviewView:
    kind, target, expires = preview_links.verify(token)
    if kind == "set":
        s = db.get(Set, target)
        if s is None or s.deleted_at is not None:
            raise not_found("This set has been deleted")
        _live_workspace(db, s.workspace_id, "set")
        return PreviewView(kind=kind, expires_at=expires, set=_public_set(db, s, expires))
    item = db.get(Item, target)
    if item is None or item.deleted_at is not None:
        raise not_found("This item has been deleted")
    _live_workspace(db, item.workspace_id, "item")
    content = links.signed(item.content, item.workspace_id, expires)
    alone = PublicSet(
        id=item.id,
        title=item.title,
        entries=[PublicEntry(id=item.id, item_id=item.id, arrangement=None, hidden_sections=None)],
        items=[PublicItem(id=item.id, kind=item.kind, title=item.title, content=content)],
        settings=links.signed(_public_settings(db, item.workspace_id), item.workspace_id, expires),
    )
    return PreviewView(kind=kind, expires_at=expires, set=alone)
