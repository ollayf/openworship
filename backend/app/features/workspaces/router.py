import uuid

from fastapi import APIRouter

from app.access import CurrentUser, Db
from app.features.workspaces import service
from app.features.workspaces.schemas import (
    GroupCreate,
    MemberOut,
    MemberUpdate,
    MeOut,
    MeUpdate,
    SettingsPatch,
    TransferOwnership,
    WorkspaceOut,
    WorkspaceUpdate,
)

router = APIRouter(tags=["workspaces"])


@router.get("/me", response_model=MeOut)
def get_me(db: Db, user: CurrentUser) -> MeOut:
    return service.me(db, user)


@router.patch("/me", response_model=MeOut)
def patch_me(body: MeUpdate, db: Db, user: CurrentUser) -> MeOut:
    return service.update_me(db, user, body.display_name)


@router.delete("/me", status_code=204)
def delete_me(db: Db, user: CurrentUser) -> None:
    service.delete_account(db, user)


@router.post("/workspaces", response_model=WorkspaceOut, status_code=201)
def create_group(body: GroupCreate, db: Db, user: CurrentUser) -> WorkspaceOut:
    return service.create_group(db, user, body.name, body.id)


@router.patch("/workspaces/{workspace_id}", response_model=WorkspaceOut)
def rename(
    workspace_id: uuid.UUID, body: WorkspaceUpdate, db: Db, user: CurrentUser
) -> WorkspaceOut:
    return service.rename(db, service.get_access(db, user, workspace_id), body.name)


@router.patch("/workspaces/{workspace_id}/settings", response_model=WorkspaceOut)
def patch_settings(
    workspace_id: uuid.UUID, body: SettingsPatch, db: Db, user: CurrentUser
) -> WorkspaceOut:
    return service.update_settings(db, service.get_access(db, user, workspace_id), body.settings)


@router.delete("/workspaces/{workspace_id}", status_code=204)
def delete_group(workspace_id: uuid.UUID, db: Db, user: CurrentUser) -> None:
    service.delete_group(db, service.get_access(db, user, workspace_id))


@router.get("/workspaces/{workspace_id}/members", response_model=list[MemberOut])
def list_members(workspace_id: uuid.UUID, db: Db, user: CurrentUser) -> list[MemberOut]:
    return service.members(db, service.get_access(db, user, workspace_id))


@router.patch("/workspaces/{workspace_id}/members/{user_id}", response_model=list[MemberOut])
def set_role(
    workspace_id: uuid.UUID, user_id: uuid.UUID, body: MemberUpdate, db: Db, user: CurrentUser
) -> list[MemberOut]:
    return service.set_role(db, service.get_access(db, user, workspace_id), user_id, body.role)


@router.delete("/workspaces/{workspace_id}/members/{user_id}", status_code=204)
def remove_member(workspace_id: uuid.UUID, user_id: uuid.UUID, db: Db, user: CurrentUser) -> None:
    service.remove_member(db, service.get_access(db, user, workspace_id), user_id)


@router.post("/workspaces/{workspace_id}/transfer", response_model=list[MemberOut])
def transfer(
    workspace_id: uuid.UUID, body: TransferOwnership, db: Db, user: CurrentUser
) -> list[MemberOut]:
    return service.transfer(db, service.get_access(db, user, workspace_id), body.user_id)
