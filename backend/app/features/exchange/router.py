import uuid

from fastapi import APIRouter, Query

from app.access import CurrentUser, Db, membership
from app.features.exchange import service
from app.features.exchange.schemas import ImportIn, ImportOut

router = APIRouter(tags=["exchange"])


@router.get("/workspaces/{workspace_id}/export")
def export(
    workspace_id: uuid.UUID,
    db: Db,
    user: CurrentUser,
    item_ids: list[uuid.UUID] | None = Query(default=None),
) -> dict:
    return service.export(db, membership(db, user, workspace_id), item_ids)


@router.post("/workspaces/{workspace_id}/import", response_model=ImportOut)
def import_file(workspace_id: uuid.UUID, body: ImportIn, db: Db, user: CurrentUser) -> ImportOut:
    return ImportOut(
        **service.import_file(db, membership(db, user, workspace_id), body.file, body.mode)
    )
