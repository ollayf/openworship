import uuid
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.access import Access
from app.codes import long_code
from app.errors import bad_request, forbidden, not_found
from app.features.invitations.models import Invitation
from app.features.invitations.schemas import InvitationOut, InvitationPreview
from app.features.workspaces.models import Membership, User, Workspace
from app.models_common import utcnow
from app.settings import get_settings


def _out(inv: Invitation) -> InvitationOut:
    return InvitationOut(
        id=inv.id,
        workspace_id=inv.workspace_id,
        role=inv.role,
        code=inv.code,
        url=f"{get_settings().public_origin}/join/{inv.code}",
        created_at=inv.created_at,
        expires_at=inv.expires_at,
        accepted_at=inv.accepted_at,
        revoked_at=inv.revoked_at,
    )


def _require_admin(access: Access) -> None:
    if access.workspace.kind != "group":
        raise bad_request("Only a group can have invitations")
    if not access.at_least("admin"):
        raise forbidden("Only an Admin can invite people")


def create(db: Session, access: Access, role: str, days: int) -> InvitationOut:
    _require_admin(access)
    if role == "admin" and access.role != "owner":
        raise forbidden("Only the Owner can invite an Admin")
    inv = Invitation(
        workspace_id=access.workspace.id,
        role=role,
        code=long_code(),
        created_by=access.user.id,
        created_at=utcnow(),
        expires_at=utcnow() + timedelta(days=days),
    )
    db.add(inv)
    db.commit()
    return _out(inv)


def list_open(db: Session, access: Access) -> list[InvitationOut]:
    _require_admin(access)
    rows = db.scalars(
        select(Invitation)
        .where(
            Invitation.workspace_id == access.workspace.id,
            Invitation.revoked_at.is_(None),
            Invitation.accepted_at.is_(None),
            Invitation.expires_at > utcnow(),
        )
        .order_by(Invitation.created_at.desc())
    )
    return [_out(i) for i in rows]


def revoke(db: Session, access: Access, invitation_id: uuid.UUID) -> None:
    _require_admin(access)
    inv = db.get(Invitation, invitation_id)
    if inv is None or inv.workspace_id != access.workspace.id:
        raise not_found("Invitation not found")
    inv.revoked_at = utcnow()
    db.commit()


def _usable(db: Session, code: str) -> tuple[Invitation, Workspace]:
    inv = db.scalar(select(Invitation).where(Invitation.code == code))
    if inv is None or inv.revoked_at is not None or inv.accepted_at is not None:
        raise not_found("This invitation is no longer valid")
    if inv.expires_at <= utcnow():
        raise not_found("This invitation has expired")
    ws = db.get(Workspace, inv.workspace_id)
    if ws is None or ws.deleted_at is not None:
        raise not_found("This invitation is no longer valid")
    return inv, ws


def preview(db: Session, user: User, code: str) -> InvitationPreview:
    inv, ws = _usable(db, code)
    return InvitationPreview(
        workspace_id=ws.id,
        workspace_name=ws.name,
        role=inv.role,
        already_member=db.get(Membership, (ws.id, user.id)) is not None,
    )


def accept(db: Session, user: User, code: str) -> InvitationPreview:
    inv, ws = _usable(db, code)
    if db.get(Membership, (ws.id, user.id)) is None:
        db.add(Membership(workspace_id=ws.id, user_id=user.id, role=inv.role))
        inv.accepted_by = user.id
        inv.accepted_at = utcnow()
        db.commit()
    return InvitationPreview(
        workspace_id=ws.id, workspace_name=ws.name, role=inv.role, already_member=True
    )
