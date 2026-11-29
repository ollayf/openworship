from sqlalchemy import select
from sqlalchemy.orm import Session

from app.adapters import get_live_channel
from app.errors import not_found
from app.features.items.service import by_ids
from app.features.live.models import LiveSession
from app.features.live.schemas import LiveState
from app.features.live.service import follow_topic, screen_topic
from app.features.media import links
from app.features.public.schemas import (
    FollowView,
    PublicEntry,
    PublicItem,
    PublicLive,
    PublicSet,
    ScreenView,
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


def _public_set(db: Session, s: Set) -> PublicSet:
    entries = entries_of(db, s.id)
    present = by_ids(db, s.workspace_id, [e.item_id for e in entries])
    ws = db.get(Workspace, s.workspace_id)
    settings = {
        k: v for k, v in ((ws.settings if ws else {}) or {}).items() if k in PUBLIC_SETTINGS
    }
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
                id=i.id, kind=i.kind, title=i.title, content=links.signed(i.content, s.workspace_id)
            )
            for i in present.values()
        ],
        settings=links.signed(settings, s.workspace_id),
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
    session = active_session(db, s.id)
    return FollowView(
        set=_public_set(db, s),
        live=PublicLive(seq=session.seq, state=LiveState.model_validate(session.state or {}))
        if session
        else None,
        channel=get_live_channel().listener_access(follow_topic(code)),
    )
