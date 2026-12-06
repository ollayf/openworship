from datetime import datetime, timedelta

from sqlalchemy import delete, select, text
from sqlalchemy.orm import Session

from app.adapters import get_storage
from app.features.agents import changes as agent_changes
from app.features.items.models import Item
from app.features.live.models import ListenerGrant, LiveSession
from app.features.media.models import MediaFile
from app.features.media.service import remove_stored, stored_keys
from app.features.sets.models import Set
from app.features.usage.models import UsageLine
from app.features.workspaces.models import Workspace
from app.models_common import utcnow
from app.settings import get_settings


def purge(db: Session) -> dict[str, int]:
    s = get_settings()
    cutoff = utcnow() - timedelta(days=s.trash_days)
    groups = _remove_old_groups(db, cutoff)
    sets = db.execute(delete(Set).where(Set.deleted_at < cutoff)).rowcount
    items = db.execute(delete(Item).where(Item.deleted_at < cutoff)).rowcount
    media = 0
    for m in db.scalars(select(MediaFile).where(MediaFile.deleted_at < cutoff)):
        get_storage().delete(m.storage_key)
        db.delete(m)
        media += 1
    idle = utcnow() - timedelta(hours=s.live_idle_hours)
    ended = 0
    for live in db.scalars(
        select(LiveSession).where(LiveSession.ended_at.is_(None), LiveSession.last_change_at < idle)
    ):
        live.ended_at = live.last_change_at + timedelta(hours=s.live_idle_hours)
        ended += 1
    grants = db.execute(delete(ListenerGrant).where(ListenerGrant.expires_at < utcnow())).rowcount
    usage_cutoff = utcnow() - timedelta(days=s.usage_keep_days)
    usage = db.execute(delete(UsageLine).where(UsageLine.at < usage_cutoff)).rowcount
    changes = agent_changes.purge(db)
    db.commit()
    viewers = _forget_old_viewers(db, s.trash_days)
    return {
        "groups": groups,
        "sets": sets,
        "items": items,
        "media": media,
        "sessions": ended,
        "grants": grants,
        "usage_lines": usage,
        "agent_changes": changes,
        "viewers": viewers,
    }


def _remove_old_groups(db: Session, cutoff: datetime) -> int:
    ids = list(
        db.scalars(
            select(Workspace.id).where(Workspace.kind == "group", Workspace.deleted_at < cutoff)
        )
    )
    if not ids:
        return 0
    files = stored_keys(db, ids)
    db.execute(delete(Workspace).where(Workspace.id.in_(ids)))
    db.commit()
    remove_stored(db, files)
    return len(ids)


def _forget_old_viewers(db: Session, days: int) -> int:
    if db.scalar(text("select to_regclass('auth.users')")) is None:
        return 0
    try:
        gone = db.execute(
            text(
                "delete from auth.users where is_anonymous is true "
                "and created_at < now() - make_interval(days => :days)"
            ),
            {"days": days},
        ).rowcount
        db.commit()
        return gone
    except Exception:
        db.rollback()
        return 0
