import uuid
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Header, HTTPException
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.adapters import get_signin
from app.adapters.signin.base import Identity, SignInError, SignInUnavailable
from app.db import get_db
from app.errors import forbidden, not_found, unavailable
from app.features.workspaces.models import Membership, User, Workspace

ROLE_RANK = {"member": 1, "admin": 2, "owner": 3}

Db = Annotated[Session, Depends(get_db)]


def _identity(authorization: str | None) -> Identity:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "Sign in first")
    try:
        return get_signin().verify(authorization[7:].strip())
    except SignInError as exc:
        raise HTTPException(401, "Your sign-in has expired. Sign in again.") from exc


def _refuse_deleted(ident: Identity) -> None:
    try:
        exists = get_signin().exists(ident.id)
    except SignInUnavailable as exc:
        raise unavailable(
            "We could not check your sign-in just now. Try again in a moment."
        ) from exc
    if not exists:
        raise HTTPException(
            401, {"message": "This account was deleted.", "code": "account_deleted"}
        )


def ensure_user(db: Session, ident: Identity) -> User:
    user = db.get(User, ident.id)
    if user is None:
        _refuse_deleted(ident)
        db.execute(
            insert(User)
            .values(id=ident.id, email=ident.email, display_name=ident.name or "")
            .on_conflict_do_nothing()
        )
        db.flush()
        user = db.get(User, ident.id)
        if user is None:
            raise HTTPException(409, "This email is already used by another account")
    if user.email != ident.email:
        user.email = ident.email
    personal = db.scalar(select(Workspace).where(Workspace.personal_user_id == user.id))
    if personal is None:
        ws = Workspace(kind="personal", name="Personal", personal_user_id=user.id, settings={})
        db.add(ws)
        db.flush()
        db.add(Membership(workspace_id=ws.id, user_id=user.id, role="owner"))
    db.commit()
    return user


def current_user(db: Db, authorization: Annotated[str | None, Header()] = None) -> User:
    return ensure_user(db, _identity(authorization))


CurrentUser = Annotated[User, Depends(current_user)]


@dataclass
class Access:
    user: User
    workspace: Workspace
    role: str

    def at_least(self, role: str) -> bool:
        return ROLE_RANK[self.role] >= ROLE_RANK[role]


def membership(
    db: Session, user: User, workspace_id: uuid.UUID, min_role: str = "member"
) -> Access:
    row = db.execute(
        select(Membership, Workspace)
        .join(Workspace, Workspace.id == Membership.workspace_id)
        .where(
            Membership.workspace_id == workspace_id,
            Membership.user_id == user.id,
            Workspace.deleted_at.is_(None),
        )
    ).first()
    if row is None:
        raise not_found("Workspace not found")
    m, ws = row
    access = Access(user=user, workspace=ws, role=m.role)
    if not access.at_least(min_role):
        raise forbidden()
    return access
