import logging
import uuid
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session, aliased

from app.access import ROLE_RANK, Access, membership
from app.adapters import get_signin
from app.adapters.signin.base import SignInUnavailable
from app.errors import bad_request, forbidden, not_found, unavailable
from app.features.agents import keys as agent_keys
from app.features.media import links
from app.features.media import service as media
from app.features.workspaces.models import Membership, User, Workspace
from app.features.workspaces.schemas import MemberOut, MeOut, UserOut, WorkspaceOut
from app.models_common import utcnow

log = logging.getLogger(__name__)

SETTINGS_KEYS = {
    "multiLanguage": bool,
    "language": str,
    "language2": (str, type(None)),
    "arrangements": bool,
    "background": dict,
    "songTemplate": dict,
    "scriptureTemplate": dict,
    "fadeMs": (int, float),
}


def _owner_id(db: Session, ws_id: uuid.UUID) -> uuid.UUID | None:
    return db.scalar(
        select(Membership.user_id).where(
            Membership.workspace_id == ws_id, Membership.role == "owner"
        )
    )


def workspace_out(db: Session, ws: Workspace, role: str) -> WorkspaceOut:
    return WorkspaceOut(
        id=ws.id,
        kind=ws.kind,
        name=ws.name,
        role=role,
        plan=ws.plan,
        settings=links.signed(ws.settings or {}, ws.id),
        created_at=ws.created_at,
        owner_id=_owner_id(db, ws.id),
    )


def me(db: Session, user: User) -> MeOut:
    rows = db.execute(
        select(Workspace, Membership.role)
        .join(Membership, Membership.workspace_id == Workspace.id)
        .where(Membership.user_id == user.id, Workspace.deleted_at.is_(None))
        .order_by(Workspace.kind.desc(), Workspace.created_at)
    ).all()
    return MeOut(
        user=UserOut(id=user.id, email=user.email, display_name=user.display_name),
        workspaces=[workspace_out(db, ws, role) for ws, role in rows],
    )


def update_me(db: Session, user: User, display_name: str) -> MeOut:
    user.display_name = display_name.strip()
    db.commit()
    return me(db, user)


def create_group(db: Session, user: User, name: str, ws_id: uuid.UUID | None) -> WorkspaceOut:
    ws = Workspace(id=ws_id or uuid.uuid4(), kind="group", name=name.strip(), settings={})
    db.add(ws)
    db.flush()
    db.add(Membership(workspace_id=ws.id, user_id=user.id, role="owner"))
    db.commit()
    return workspace_out(db, ws, "owner")


def rename(db: Session, access: Access, name: str) -> WorkspaceOut:
    if access.workspace.kind == "personal":
        raise bad_request("A personal workspace can't be renamed")
    if not access.at_least("admin"):
        raise forbidden("Only an Admin can rename the group")
    access.workspace.name = name.strip()
    db.commit()
    return workspace_out(db, access.workspace, access.role)


def clean_settings(patch: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for key, value in patch.items():
        if key not in SETTINGS_KEYS:
            raise bad_request(f"Unknown setting {key!r}")
        if not isinstance(value, SETTINGS_KEYS[key]):
            raise bad_request(f"Setting {key!r} has the wrong type")
        out[key] = links.plain(value)
    return out


def update_settings(db: Session, access: Access, patch: dict[str, Any]) -> WorkspaceOut:
    if access.workspace.kind == "group" and not access.at_least("admin"):
        raise forbidden("Only an Admin can change the group's settings")
    merged = {**(access.workspace.settings or {}), **clean_settings(patch)}
    access.workspace.settings = merged
    db.commit()
    from app.features.live import service as live

    live.content_changed_for_workspace(db, access.workspace.id)
    return workspace_out(db, access.workspace, access.role)


def delete_group(db: Session, access: Access) -> None:
    if access.workspace.kind == "personal":
        raise bad_request("A personal workspace can't be deleted")
    if access.role != "owner":
        raise forbidden("Only the Owner can delete the group")
    access.workspace.deleted_at = utcnow()
    db.commit()


def members(db: Session, access: Access) -> list[MemberOut]:
    rows = db.execute(
        select(Membership, User)
        .join(User, User.id == Membership.user_id)
        .where(Membership.workspace_id == access.workspace.id)
        .order_by(Membership.created_at)
    ).all()
    return [
        MemberOut(
            user_id=u.id,
            email=u.email,
            display_name=u.display_name,
            role=m.role,
            joined_at=m.created_at,
        )
        for m, u in rows
    ]


def _member(db: Session, ws_id: uuid.UUID, user_id: uuid.UUID) -> Membership:
    m = db.get(Membership, (ws_id, user_id))
    if m is None:
        raise not_found("Member not found")
    return m


def set_role(db: Session, access: Access, user_id: uuid.UUID, role: str) -> list[MemberOut]:
    if not access.at_least("admin"):
        raise forbidden("Only an Admin can change roles")
    m = _member(db, access.workspace.id, user_id)
    if m.role == "owner":
        raise bad_request("The Owner's role can only change by handing the group to someone else")
    m.role = role
    if ROLE_RANK[role] < ROLE_RANK["admin"]:
        agent_keys.switch_off_all(db, access.workspace.id, user_id)
    db.commit()
    return members(db, access)


def remove_member(db: Session, access: Access, user_id: uuid.UUID) -> None:
    if access.workspace.kind == "personal":
        raise bad_request("A personal workspace has no other members")
    m = _member(db, access.workspace.id, user_id)
    leaving = user_id == access.user.id
    if m.role == "owner":
        raise bad_request(
            "The Owner can't leave. Hand the group to someone else first, or delete it."
        )
    if not leaving and not access.at_least("admin"):
        raise forbidden("Only an Admin can remove members")
    if not leaving and m.role == "admin" and access.role != "owner":
        raise forbidden("Only the Owner can remove an Admin")
    db.delete(m)
    agent_keys.switch_off_all(db, access.workspace.id, user_id)
    db.commit()


def transfer(db: Session, access: Access, user_id: uuid.UUID) -> list[MemberOut]:
    if access.role != "owner":
        raise forbidden("Only the Owner can hand the group over")
    target = _member(db, access.workspace.id, user_id)
    current = _member(db, access.workspace.id, access.user.id)
    current.role = "admin"
    db.flush()
    target.role = "owner"
    db.commit()
    access.role = "admin"
    return members(db, access)


def get_access(db: Session, user: User, ws_id: uuid.UUID, min_role: str = "member") -> Access:
    return membership(db, user, ws_id, min_role)


def delete_account(db: Session, user: User) -> None:
    owned = db.scalars(
        select(Membership.workspace_id)
        .join(Workspace, Workspace.id == Membership.workspace_id)
        .where(
            Membership.user_id == user.id,
            Membership.role == "owner",
            Workspace.kind == "group",
            Workspace.deleted_at.is_(None),
        )
    ).all()
    for ws_id in owned:
        others = db.scalar(
            select(func.count())
            .select_from(Membership)
            .where(Membership.workspace_id == ws_id, Membership.user_id != user.id)
        )
        if others:
            name = db.get(Workspace, ws_id).name
            raise bad_request(
                f"You own the group {name!r}. "
                "Hand it to another member or remove its members first."
            )
    other = aliased(Membership)
    owned = [
        *owned,
        *db.scalars(
            select(Membership.workspace_id)
            .join(Workspace, Workspace.id == Membership.workspace_id)
            .where(
                Membership.user_id == user.id,
                Workspace.kind == "group",
                Workspace.deleted_at.is_not(None),
                ~select(other.user_id)
                .where(other.workspace_id == Workspace.id, other.user_id != user.id)
                .exists(),
            )
        ),
    ]
    personal = db.scalar(select(Workspace).where(Workspace.personal_user_id == user.id))
    db.execute(select(User.id).where(User.id == user.id).with_for_update())
    going = [*owned, *([personal.id] if personal is not None else [])]
    files = media.stored_keys(db, going)
    for ws_id in owned:
        ws = db.get(Workspace, ws_id)
        if ws is not None:
            db.delete(ws)
    person = user.id
    db.delete(user)
    db.flush()
    try:
        get_signin().remove(person)
    except SignInUnavailable as exc:
        db.rollback()
        log.exception("Could not remove the sign-in of %s; the account was kept", person)
        raise unavailable(
            "We could not delete your account just now. Nothing was removed. Try again."
        ) from exc
    db.commit()
    media.remove_stored(db, files)
