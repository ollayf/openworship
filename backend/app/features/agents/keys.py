import hashlib
import re
import secrets
import unicodedata
import uuid
from datetime import timedelta

from fastapi import HTTPException
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.access import Access, membership
from app.errors import bad_request, forbidden, not_found
from app.features.agents.models import AgentKey
from app.features.agents.schemas import AgentKeyMade, AgentKeyOut, GroupAgentKeyOut
from app.features.workspaces.models import Membership, User, Workspace
from app.models_common import utcnow

PREFIX = "owk_"
LIVE_LIMIT = 5
TOUCH_EVERY = timedelta(minutes=1)
SHAPE = re.compile(r"owk_[A-Za-z0-9_-]{43}")


HIDDEN = ("Cc", "Cf", "Zl", "Zp")
JOINERS = ("\u200c", "\u200d")


def _shown(c: str) -> bool:
    if c in JOINERS or "\U000e0020" <= c <= "\U000e007f":
        return True
    return unicodedata.category(c) not in HIDDEN


def clean_name(name: str) -> str:
    return "".join(c for c in name if _shown(c)).strip()


def hash_of(secret: str) -> str:
    return hashlib.sha256(secret.encode()).hexdigest()


def may_make(access: Access) -> bool:
    return access.workspace.kind == "personal" or access.at_least("admin")


def _out(key: AgentKey, ws: Workspace) -> AgentKeyOut:
    return AgentKeyOut(
        id=key.id,
        workspace_id=ws.id,
        workspace_name=ws.name,
        workspace_kind=ws.kind,
        name=clean_name(key.name),
        hint=key.hint,
        created_at=key.created_at,
        last_used_at=key.last_used_at,
    )


def person_name(user: User) -> str:
    return user.display_name.strip() or "No name"


def owns_group(access: Access) -> bool:
    return access.workspace.kind == "group" and access.role == "owner"


def mine(db: Session, user: User) -> list[AgentKeyOut]:
    rows = db.execute(
        select(AgentKey, Workspace)
        .join(Workspace, Workspace.id == AgentKey.workspace_id)
        .where(
            AgentKey.user_id == user.id,
            AgentKey.switched_off_at.is_(None),
            Workspace.deleted_at.is_(None),
        )
        .order_by(AgentKey.created_at.desc())
    ).all()
    return [_out(k, ws) for k, ws in rows]


def make(db: Session, user: User, workspace_id: uuid.UUID, name: str) -> AgentKeyMade:
    db.execute(
        select(Membership.role)
        .where(Membership.workspace_id == workspace_id, Membership.user_id == user.id)
        .with_for_update()
    )
    access = membership(db, user, workspace_id)
    if not may_make(access):
        raise forbidden("Only the Owner and Admins of a group can make an Agent key for it")
    live = db.scalar(
        select(func.count())
        .select_from(AgentKey)
        .where(
            AgentKey.user_id == user.id,
            AgentKey.workspace_id == workspace_id,
            AgentKey.switched_off_at.is_(None),
        )
    )
    if (live or 0) >= LIVE_LIMIT:
        raise bad_request(
            f"You already have {LIVE_LIMIT} keys of your own for this workspace. "
            "Switch one off first."
        )
    secret = PREFIX + secrets.token_urlsafe(32)
    key = AgentKey(
        user_id=user.id,
        workspace_id=workspace_id,
        name=clean_name(name),
        hint=f"{secret[: len(PREFIX) + 4]}…{secret[-4:]}",
        key_hash=hash_of(secret),
    )
    db.add(key)
    db.commit()
    db.refresh(key)
    return AgentKeyMade(**_out(key, access.workspace).model_dump(), secret=secret)


def in_group(db: Session, access: Access) -> list[GroupAgentKeyOut]:
    if not owns_group(access):
        raise forbidden("Only the Owner of a group can see everyone's Agent keys for it")
    rows = db.execute(
        select(AgentKey, User)
        .join(User, User.id == AgentKey.user_id)
        .where(
            AgentKey.workspace_id == access.workspace.id,
            AgentKey.switched_off_at.is_(None),
        )
        .order_by(AgentKey.created_at.desc())
    ).all()
    return [
        GroupAgentKeyOut(
            **_out(k, access.workspace).model_dump(),
            person_name=person_name(u),
            mine=u.id == access.user.id,
        )
        for k, u in rows
    ]


def _is_owner_of(db: Session, user: User, workspace_id: uuid.UUID) -> bool:
    found = db.scalar(
        select(Membership.user_id)
        .join(Workspace, Workspace.id == Membership.workspace_id)
        .where(
            Membership.workspace_id == workspace_id,
            Membership.user_id == user.id,
            Membership.role == "owner",
            Workspace.kind == "group",
            Workspace.deleted_at.is_(None),
        )
    )
    return found is not None


def switch_off(db: Session, user: User, key_id: uuid.UUID) -> None:
    key = db.get(AgentKey, key_id)
    if key is None or key.switched_off_at is not None:
        raise not_found("Agent key not found")
    if key.user_id != user.id and not _is_owner_of(db, user, key.workspace_id):
        raise not_found("Agent key not found")
    key.switched_off_at = utcnow()
    db.commit()


def switch_off_all(db: Session, workspace_id: uuid.UUID, user_id: uuid.UUID) -> None:
    db.execute(
        update(AgentKey)
        .where(
            AgentKey.workspace_id == workspace_id,
            AgentKey.user_id == user_id,
            AgentKey.switched_off_at.is_(None),
        )
        .values(switched_off_at=utcnow())
    )


NEW_KEY = "Your person can make a new key in Settings, Agent access, and set you up with it."


class KeyRefused(HTTPException):
    def __init__(self, message: str, missing: bool = False, told: str | None = None):
        super().__init__(401, message)
        self.missing = missing
        self.told = told


def check(db: Session, authorization: str | None) -> tuple[AgentKey, Access]:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise KeyRefused("Send your Agent key as 'Authorization: Bearer <key>'", missing=True)
    secret = authorization[7:].strip()
    if not SHAPE.fullmatch(secret):
        raise KeyRefused("This Agent key isn't valid or has been switched off")
    key = db.scalar(select(AgentKey).where(AgentKey.key_hash == hash_of(secret)))
    if key is None:
        raise KeyRefused("This Agent key isn't valid or has been switched off")
    if key.switched_off_at is not None:
        raise KeyRefused(
            "This Agent key isn't valid or has been switched off",
            told=f"This Agent key has been switched off, so nothing was done. {NEW_KEY}",
        )
    row = db.execute(
        select(Membership, Workspace, User)
        .join(Workspace, Workspace.id == Membership.workspace_id)
        .join(User, User.id == Membership.user_id)
        .where(
            Membership.workspace_id == key.workspace_id,
            Membership.user_id == key.user_id,
            Workspace.deleted_at.is_(None),
        )
    ).first()
    if row is None:
        raise KeyRefused(
            "This Agent key's person is no longer in its workspace",
            told="This Agent key's person is no longer in its workspace, so nothing was done.",
        )
    m, ws, user = row
    access = Access(user=user, workspace=ws, role=m.role)
    if not may_make(access):
        raise KeyRefused(
            "This Agent key's person is no longer an Owner or Admin of the group",
            told="This Agent key's person is no longer an Owner or Admin of the group, so "
            f"nothing was done. {NEW_KEY}",
        )
    return key, access


def authenticate(db: Session, authorization: str | None) -> tuple[AgentKey, Access]:
    key, access = check(db, authorization)
    now = utcnow()
    if key.last_used_at is None or key.last_used_at < now - TOUCH_EVERY:
        key.last_used_at = now
        db.commit()
    return key, access
