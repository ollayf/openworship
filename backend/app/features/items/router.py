import uuid
from datetime import datetime

from fastapi import APIRouter

from app.access import CurrentUser, Db, membership
from app.features.items import service
from app.features.items.schemas import ItemCopy, ItemCreate, ItemOut, ItemSave

router = APIRouter(tags=["items"])


@router.get("/workspaces/{workspace_id}/items", response_model=list[ItemOut])
def list_items(
    workspace_id: uuid.UUID,
    db: Db,
    user: CurrentUser,
    q: str | None = None,
    since: datetime | None = None,
) -> list[ItemOut]:
    return service.list_items(db, membership(db, user, workspace_id), q, since)


@router.post("/workspaces/{workspace_id}/items", response_model=ItemOut, status_code=201)
def create_item(workspace_id: uuid.UUID, body: ItemCreate, db: Db, user: CurrentUser) -> ItemOut:
    return service.create(
        db, membership(db, user, workspace_id), body.kind, body.title, body.content, body.id
    )


@router.get("/workspaces/{workspace_id}/trash/items", response_model=list[ItemOut])
def trash(workspace_id: uuid.UUID, db: Db, user: CurrentUser) -> list[ItemOut]:
    return service.deleted_items(db, membership(db, user, workspace_id))


@router.get("/items/{item_id}", response_model=ItemOut)
def get_item(item_id: uuid.UUID, db: Db, user: CurrentUser) -> ItemOut:
    item, _ = service.load(db, user, item_id)
    return service.out(item)


@router.put("/items/{item_id}", response_model=ItemOut)
def save_item(item_id: uuid.UUID, body: ItemSave, db: Db, user: CurrentUser) -> ItemOut:
    return service.save(db, user, item_id, body.title, body.content, body.version, body.kind)


@router.delete("/items/{item_id}", status_code=204)
def delete_item(item_id: uuid.UUID, db: Db, user: CurrentUser) -> None:
    service.delete(db, user, item_id)


@router.post("/items/{item_id}/restore", response_model=ItemOut)
def restore_item(item_id: uuid.UUID, db: Db, user: CurrentUser) -> ItemOut:
    return service.restore(db, user, item_id)


@router.post("/items/{item_id}/copy", response_model=ItemOut, status_code=201)
def copy_item(item_id: uuid.UUID, body: ItemCopy, db: Db, user: CurrentUser) -> ItemOut:
    return service.copy_to(db, user, item_id, body.workspace_id, body.id)
