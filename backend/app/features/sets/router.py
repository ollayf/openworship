import uuid

from fastapi import APIRouter

from app.access import CurrentUser, Db, membership
from app.features.sets import service
from app.features.sets.schemas import SetCreate, SetDetail, SetLinkOut, SetOut, SetSave

router = APIRouter(tags=["sets"])


@router.get("/workspaces/{workspace_id}/sets", response_model=list[SetOut])
def list_sets(workspace_id: uuid.UUID, db: Db, user: CurrentUser) -> list[SetOut]:
    return service.list_sets(db, membership(db, user, workspace_id))


@router.post("/workspaces/{workspace_id}/sets", response_model=SetOut, status_code=201)
def create_set(workspace_id: uuid.UUID, body: SetCreate, db: Db, user: CurrentUser) -> SetOut:
    return service.create(db, membership(db, user, workspace_id), body.title, body.entries, body.id)


@router.get("/workspaces/{workspace_id}/trash/sets", response_model=list[SetOut])
def trash(workspace_id: uuid.UUID, db: Db, user: CurrentUser) -> list[SetOut]:
    return service.deleted_sets(db, membership(db, user, workspace_id))


@router.get("/sets/{set_id}", response_model=SetDetail)
def get_set(set_id: uuid.UUID, db: Db, user: CurrentUser) -> SetDetail:
    s, _ = service.load(db, user, set_id)
    return service.detail(db, s)


@router.put("/sets/{set_id}", response_model=SetOut)
def save_set(set_id: uuid.UUID, body: SetSave, db: Db, user: CurrentUser) -> SetOut:
    return service.save(db, user, set_id, body.title, body.entries, body.version)


@router.delete("/sets/{set_id}", status_code=204)
def delete_set(set_id: uuid.UUID, db: Db, user: CurrentUser) -> None:
    service.delete(db, user, set_id)


@router.post("/sets/{set_id}/restore", response_model=SetOut)
def restore_set(set_id: uuid.UUID, db: Db, user: CurrentUser) -> SetOut:
    return service.restore(db, user, set_id)


@router.put("/sets/{set_id}/link", response_model=SetLinkOut)
def link_on(set_id: uuid.UUID, db: Db, user: CurrentUser, replace: bool = False) -> SetLinkOut:
    return service.link_on(db, user, set_id, replace)


@router.delete("/sets/{set_id}/link", status_code=204)
def link_off(set_id: uuid.UUID, db: Db, user: CurrentUser) -> None:
    service.link_off(db, user, set_id)
