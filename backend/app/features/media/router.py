import uuid

from fastapi import APIRouter, HTTPException, Request, UploadFile
from fastapi.responses import Response

from app.access import CurrentUser, Db, membership
from app.adapters import get_storage
from app.features.media import service
from app.features.media.schemas import MediaDelete, MediaOut, UsageOut

router = APIRouter(tags=["media"])


@router.post("/workspaces/{workspace_id}/media", response_model=MediaOut, status_code=201)
async def upload(
    workspace_id: uuid.UUID, file: UploadFile, request: Request, db: Db, user: CurrentUser
) -> MediaOut:
    data = await file.read()
    return service.upload(
        db,
        membership(db, user, workspace_id),
        data,
        file.content_type or "application/octet-stream",
    )


@router.get("/workspaces/{workspace_id}/media/usage", response_model=UsageOut)
def usage(workspace_id: uuid.UUID, db: Db, user: CurrentUser) -> UsageOut:
    return service.usage(db, membership(db, user, workspace_id))


@router.post("/workspaces/{workspace_id}/media/delete", status_code=204)
def delete(workspace_id: uuid.UUID, body: MediaDelete, db: Db, user: CurrentUser) -> None:
    service.delete_by_url(db, membership(db, user, workspace_id), body.url)


files_router = APIRouter(tags=["media"], include_in_schema=False)


@files_router.get("/media/files/{key:path}")
def serve(key: str) -> Response:
    storage = get_storage()
    read = getattr(storage, "read", None)
    if read is None:
        raise HTTPException(404)
    try:
        found = read(key)
    except ValueError as exc:
        raise HTTPException(404) from exc
    if found is None:
        raise HTTPException(404)
    data, kind = found
    return Response(
        data, media_type=kind, headers={"Cache-Control": "public, max-age=31536000, immutable"}
    )
