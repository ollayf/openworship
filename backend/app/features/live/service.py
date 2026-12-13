import uuid
from collections.abc import Iterable
from datetime import datetime, timedelta
from typing import Any

from fastapi import HTTPException
from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.adapters import get_live_channel, get_signin
from app.adapters.signin.base import SignInError
from app.codes import long_code
from app.errors import conflict, forbidden, not_found
from app.features.items.models import Item
from app.features.live.models import ListenerGrant, LiveSession
from app.features.live.schemas import ControlIn, JoinOut, LiveOut, LiveState, Slot
from app.features.sets.models import Set, SetEntry
from app.features.workspaces.models import User
from app.models_common import utcnow
from app.settings import get_settings


def screen_topic(code: str) -> str:
    return f"screen-{code}"


def sheet_topic(code: str) -> str:
    return f"sheet-{code}"


def join_topic(code: str) -> str:
    return f"join-{code}"


def join_url(code: str) -> str:
    return f"{get_settings().public_origin}/live/{code}"


def _fresh(holder: dict[str, Any] | None, now: datetime) -> bool:
    if not holder or not holder.get("seen"):
        return False
    seen = datetime.fromisoformat(holder["seen"])
    return now - seen < timedelta(seconds=get_settings().control_fresh_seconds)


def _held(session: LiveSession) -> list[Slot]:
    now = utcnow()
    controls = session.controls or {}
    return [slot for slot in ("computer", "phone") if _fresh(controls.get(slot), now)]


def _slot_of(session: LiveSession, device: str) -> str | None:
    for slot, holder in (session.controls or {}).items():
        if holder.get("device") == device:
            return slot
    return None


def out(
    db: Session,
    session: LiveSession,
    control: str | None = None,
    content: str | None = None,
) -> LiveOut:
    from app.features.sets.service import projection_url, sheet_url

    return LiveOut(
        id=session.id,
        set_id=session.set_id,
        workspace_id=session.workspace_id,
        operator_id=session.operator_id,
        projection_code=session.projection_code,
        projection_url=projection_url(session.projection_code),
        sheet_code=session.sheet_code,
        sheet_url=sheet_url(session.sheet_code),
        join_code=session.join_code,
        join_url=join_url(session.join_code),
        state=LiveState.model_validate(session.state or {}),
        seq=session.seq,
        started_at=session.started_at,
        last_change_at=session.last_change_at,
        ended_at=session.ended_at,
        screens=_screens(db, session),
        held=_held(session),
        control=control,
        content=content,
        channel=None
        if session.ended_at
        else get_live_channel().listener_access(join_topic(session.join_code)),
    )


def _screens(db: Session, session: LiveSession) -> int:
    topic = screen_topic(session.projection_code)
    count = getattr(get_live_channel(), "listener_count", None)
    if count:
        return count(topic)
    now = utcnow()
    since = now - timedelta(seconds=get_settings().screen_connected_seconds)
    return db.scalar(
        select(func.count())
        .select_from(ListenerGrant)
        .where(
            ListenerGrant.topic == topic,
            ListenerGrant.checked_in_at >= since,
            ListenerGrant.expires_at > now,
        )
    )


def _publish(db: Session, session: LiveSession, event: str, payload: dict[str, Any]) -> None:
    channel = get_live_channel()
    channel.publish(screen_topic(session.projection_code), event, payload)
    channel.publish(join_topic(session.join_code), event, payload)
    channel.publish(sheet_topic(session.sheet_code), event, payload)


def _holder(user: User, device: str) -> dict[str, Any]:
    return {"device": device, "user": str(user.id), "seen": utcnow().isoformat()}


def _claim(db: Session, session: LiveSession, user: User, want: ControlIn) -> str:
    db.refresh(session, with_for_update=True)
    controls = dict(session.controls or {})
    holder = controls.get(want.slot)
    taken = holder is not None and holder.get("device") != want.device
    if taken and _fresh(holder, utcnow()) and not want.take:
        db.commit()
        return "ask"
    controls = {k: v for k, v in controls.items() if v.get("device") != want.device}
    controls[want.slot] = _holder(user, want.device)
    session.controls = controls
    session.operator_id = user.id
    db.commit()
    return "yes"


def start(db: Session, user: User, set_id: uuid.UUID, want: ControlIn | None = None) -> LiveOut:
    from app.features.sets.service import active_session, load

    s, access = load(db, user, set_id)
    existing = active_session(db, s.id)
    if existing is not None:
        if want is None:
            existing.operator_id = access.user.id
            db.commit()
            return out(db, existing)
        return out(db, existing, control=_claim(db, existing, access.user, want))
    session = LiveSession(
        workspace_id=s.workspace_id,
        set_id=s.id,
        operator_id=access.user.id,
        projection_code=long_code(),
        join_code=long_code(),
        sheet_code=long_code(),
        controls={want.slot: _holder(access.user, want.device)} if want else {},
        state={},
        seq=0,
        started_at=utcnow(),
        last_change_at=utcnow(),
    )
    db.add(session)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        again = active_session(db, s.id)
        if again is None:
            raise
        if want is None:
            return out(db, again)
        return out(db, again, control=_claim(db, again, access.user, want))
    return out(db, session, control="yes" if want else None)


def current(db: Session, user: User, set_id: uuid.UUID) -> LiveOut | None:
    from app.features.sets.service import active_session, load

    s, _ = load(db, user, set_id)
    session = active_session(db, s.id)
    return out(db, session) if session else None


def _load(db: Session, user: User, live_id: uuid.UUID) -> LiveSession:
    from app.access import membership
    from app.features.sets.service import active_session

    session = db.get(LiveSession, live_id)
    if session is None:
        raise not_found("Live session not found")
    membership(db, user, session.workspace_id)
    if session.ended_at is None:
        active_session(db, session.set_id)
        db.refresh(session)
    return session


def get(db: Session, user: User, live_id: uuid.UUID) -> LiveOut:
    return out(db, _load(db, user, live_id))


def content_of(db: Session, set_id: uuid.UUID) -> str:
    s = db.get(Set, set_id)
    newest = db.scalar(
        select(func.max(Item.updated_at))
        .join(SetEntry, SetEntry.item_id == Item.id)
        .where(SetEntry.set_id == set_id)
    )
    version = s.version if s else 0
    return f"{version}:{newest.isoformat() if newest else ''}"


def beat(db: Session, user: User, live_id: uuid.UUID, device: str) -> LiveOut:
    session = _load(db, user, live_id)
    content = content_of(db, session.set_id)
    if session.ended_at is not None:
        return out(db, session, control="no", content=content)
    slot = _slot_of(session, device)
    if slot is None:
        return out(db, session, control="no", content=content)
    seen = (session.controls or {})[slot].get("seen")
    if not seen or utcnow() - datetime.fromisoformat(seen) >= timedelta(seconds=5):
        db.refresh(session, with_for_update=True)
        controls = dict(session.controls or {})
        holder = controls.get(slot)
        if holder is None or holder.get("device") != device:
            db.commit()
            return out(db, session, control="no", content=content)
        controls[slot] = {**holder, "seen": utcnow().isoformat()}
        session.controls = controls
        db.commit()
    return out(db, session, control="yes", content=content)


def release(db: Session, user: User, live_id: uuid.UUID, device: str) -> LiveOut:
    session = _load(db, user, live_id)
    if session.ended_at is not None:
        return out(db, session, control="no")
    db.refresh(session, with_for_update=True)
    controls = session.controls or {}
    session.controls = {k: v for k, v in controls.items() if v.get("device") != device}
    db.commit()
    return out(db, session, control="no")


def control(db: Session, user: User, live_id: uuid.UUID, want: ControlIn) -> LiveOut:
    session = _load(db, user, live_id)
    if session.ended_at is not None:
        raise HTTPException(410, "This live session has ended")
    return out(db, session, control=_claim(db, session, user, want))


def join(db: Session, user: User, code: str) -> JoinOut:
    from app.access import membership
    from app.features.sets.service import active_session

    session = db.scalar(select(LiveSession).where(LiveSession.join_code == code))
    if (
        session is None
        or session.ended_at is not None
        or active_session(db, session.set_id) is None
    ):
        raise not_found("This session has ended")
    try:
        membership(db, user, session.workspace_id)
        may = True
    except HTTPException:
        may = False
    return JoinOut(
        live_id=session.id,
        set_id=session.set_id,
        workspace_id=session.workspace_id,
        may_control=may,
    )


def report(
    db: Session,
    user: User,
    live_id: uuid.UUID,
    seq: int,
    state: LiveState,
    device: str | None = None,
) -> LiveOut:
    session = _load(db, user, live_id)
    if session.ended_at is not None:
        raise HTTPException(410, "This live session has ended")
    if device is not None:
        db.refresh(session, with_for_update=True)
        slot = _slot_of(session, device)
        if slot is None:
            db.commit()
            raise conflict("Another device took control")
        controls = dict(session.controls or {})
        controls[slot] = {**controls[slot], "seen": utcnow().isoformat()}
        session.controls = controls
        seq = max(seq, session.seq + 1)
    elif session.controls:
        raise conflict("Another device took control")
    elif seq <= session.seq:
        return out(db, session)
    session.seq = seq
    session.state = state.model_dump(exclude_none=True)
    session.last_change_at = utcnow()
    session.operator_id = user.id
    db.commit()
    _publish(db, session, "state", {"seq": seq, "state": session.state})
    return out(db, session)


def end(db: Session, user: User, live_id: uuid.UUID) -> LiveOut:
    session = _load(db, user, live_id)
    if session.ended_at is None:
        session.ended_at = utcnow()
        db.commit()
        _publish(db, session, "ended", {})
    return out(db, session)


def end_for_set(db: Session, set_id: uuid.UUID) -> None:
    for session in db.scalars(
        select(LiveSession).where(LiveSession.set_id == set_id, LiveSession.ended_at.is_(None))
    ):
        session.ended_at = utcnow()
        _publish(db, session, "ended", {})
    db.flush()


def _active_for_sets(db: Session, set_ids: Iterable[uuid.UUID]) -> list[LiveSession]:
    ids = list(set(set_ids))
    if not ids:
        return []
    return list(
        db.scalars(
            select(LiveSession).where(LiveSession.set_id.in_(ids), LiveSession.ended_at.is_(None))
        )
    )


def content_changed_for_set(db: Session, set_id: uuid.UUID) -> None:
    for session in _active_for_sets(db, [set_id]):
        _publish(db, session, "content", {})


def content_changed_for_items(db: Session, item_ids: list[uuid.UUID]) -> None:
    set_ids = set(db.scalars(select(SetEntry.set_id).where(SetEntry.item_id.in_(item_ids))))
    for set_id in set_ids:
        content_changed_for_set(db, set_id)


def content_changed_for_workspace(db: Session, workspace_id: uuid.UUID) -> None:
    set_ids = db.scalars(
        select(Set.id).where(Set.workspace_id == workspace_id, Set.deleted_at.is_(None))
    )
    for set_id in set_ids:
        content_changed_for_set(db, set_id)


def _topic_is_open(db: Session, topic: str) -> bool:
    from app.features.sets.service import active_session

    kind, _, code = topic.partition("-")
    columns = {
        "screen": LiveSession.projection_code,
        "join": LiveSession.join_code,
        "sheet": LiveSession.sheet_code,
    }
    if kind not in columns:
        return False
    session = db.scalar(select(LiveSession).where(columns[kind] == code))
    return (
        session is not None
        and session.ended_at is None
        and active_session(db, session.set_id) is not None
    )


def _viewer(authorization: str | None) -> uuid.UUID:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "Sign in first")
    try:
        return get_signin().viewer(authorization[7:].strip())
    except SignInError as exc:
        raise HTTPException(401, "This viewer pass has expired") from exc


def grant_listener(db: Session, authorization: str | None, topic: str) -> None:
    viewer = _viewer(authorization)
    if not _topic_is_open(db, topic):
        raise not_found("This link has ended")
    expires = utcnow() + timedelta(hours=get_settings().listen_grant_hours)
    db.execute(
        insert(ListenerGrant)
        .values(viewer_id=viewer, topic=topic, expires_at=expires)
        .on_conflict_do_update(
            index_elements=[ListenerGrant.viewer_id, ListenerGrant.topic],
            set_={"expires_at": expires},
        )
    )
    db.commit()


def check_in(db: Session, authorization: str | None, topic: str) -> None:
    viewer = _viewer(authorization)
    if not topic.startswith("screen-") or not _topic_is_open(db, topic):
        raise not_found("This Projection link has ended")
    now = utcnow()
    done = db.execute(
        update(ListenerGrant)
        .where(
            ListenerGrant.viewer_id == viewer,
            ListenerGrant.topic == topic,
            ListenerGrant.expires_at > now,
        )
        .values(checked_in_at=now)
    )
    if done.rowcount == 0:
        raise forbidden("Ask to listen to this Projection link first")
    db.commit()
