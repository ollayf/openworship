from datetime import timedelta

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.adapters import get_storage
from app.features.items.models import Item
from app.features.live.models import LiveSession
from app.features.media.models import MediaFile
from app.features.sets.models import Set
from app.models_common import utcnow
from app.settings import get_settings


def purge(db: Session) -> dict[str, int]:
    s = get_settings()
    cutoff = utcnow() - timedelta(days=s.trash_days)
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
    db.commit()
    return {"sets": sets, "items": items, "media": media, "sessions": ended}
