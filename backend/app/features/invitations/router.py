import uuid

from fastapi import APIRouter

from app.access import CurrentUser, Db, membership
from app.features.invitations import service
from app.features.invitations.schemas import (
    InvitationCreate,
    InvitationOut,
    InvitationPreview,
)

router = APIRouter(tags=["invitations"])


@router.post(
    "/workspaces/{workspace_id}/invitations", response_model=InvitationOut, status_code=201
)
def create(
    workspace_id: uuid.UUID, body: InvitationCreate, db: Db, user: CurrentUser
) -> InvitationOut:
    return service.create(db, membership(db, user, workspace_id), body.role, body.days)


@router.get("/workspaces/{workspace_id}/invitations", response_model=list[InvitationOut])
def list_open(workspace_id: uuid.UUID, db: Db, user: CurrentUser) -> list[InvitationOut]:
    return service.list_open(db, membership(db, user, workspace_id))


@router.delete("/workspaces/{workspace_id}/invitations/{invitation_id}", status_code=204)
def revoke(workspace_id: uuid.UUID, invitation_id: uuid.UUID, db: Db, user: CurrentUser) -> None:
    service.revoke(db, membership(db, user, workspace_id), invitation_id)


@router.get("/invitations/{code}", response_model=InvitationPreview)
def preview(code: str, db: Db, user: CurrentUser) -> InvitationPreview:
    return service.preview(db, user, code)


@router.post("/invitations/{code}/accept", response_model=InvitationPreview)
def accept(code: str, db: Db, user: CurrentUser) -> InvitationPreview:
    return service.accept(db, user, code)
