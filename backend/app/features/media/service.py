import hashlib
import logging
import uuid
from typing import Any

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.access import Access, membership
from app.adapters import get_storage
from app.errors import bad_request, not_found
from app.features.media import links
from app.features.media.models import MediaFile
from app.features.media.schemas import MediaOut, UsageOut
from app.features.workspaces.models import Workspace
from app.models_common import utcnow
from app.settings import get_settings

log = logging.getLogger(__name__)

ALLOWED = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
    "image/svg+xml": "svg",
    "video/mp4": "mp4",
    "video/webm": "webm",
    "video/quicktime": "mov",
}


def usage(db: Session, access: Access) -> UsageOut:
    used = db.scalar(
        select(func.coalesce(func.sum(MediaFile.bytes), 0)).where(
            MediaFile.workspace_id == access.workspace.id, MediaFile.deleted_at.is_(None)
        )
    )
    return UsageOut(used=int(used or 0), quota=get_settings().workspace_media_quota_bytes)


def _out(m: MediaFile) -> MediaOut:
    return MediaOut(
        id=m.id,
        url=links.sign(m.storage_key),
        content_type=m.content_type,
        bytes=m.bytes,
    )


def _check_room(db: Session, access: Access, size: int) -> None:
    if usage(db, access).used + size > get_settings().workspace_media_quota_bytes:
        raise HTTPException(
            413,
            {
                "message": "This workspace's storage is full. Delete unused media to make room.",
                "code": "quota",
            },
        )


def upload(db: Session, access: Access, data: bytes, content_type: str) -> MediaOut:
    content_type = content_type.split(";")[0].strip().lower()
    if content_type not in ALLOWED:
        raise bad_request("Only images and MP4, WebM or MOV videos can be uploaded")
    settings = get_settings()
    if len(data) == 0:
        raise bad_request("The file is empty")
    if len(data) > settings.max_upload_bytes:
        raise HTTPException(
            413,
            {
                "message": f"Files can be at most {settings.max_upload_bytes // (1024 * 1024)} MB",
                "code": "too_large",
            },
        )
    digest = hashlib.sha256(data).hexdigest()
    existing = db.scalar(
        select(MediaFile).where(
            MediaFile.workspace_id == access.workspace.id,
            MediaFile.sha256 == digest,
            MediaFile.deleted_at.is_(None),
        )
    )
    if existing is not None:
        return _out(existing)
    _check_room(db, access, len(data))
    file_id = uuid.uuid4()
    workspace_id = access.workspace.id
    key = f"{workspace_id}/{file_id}.{ALLOWED[content_type]}"
    get_storage().put(key, data, content_type)
    m = MediaFile(
        id=file_id,
        workspace_id=workspace_id,
        storage_key=key,
        content_type=content_type,
        bytes=len(data),
        sha256=digest,
        created_by=access.user.id,
    )
    db.add(m)
    try:
        db.commit()
    except Exception:
        db.rollback()
        remove_stored(db, [key])
        if not _still_there(db, workspace_id):
            raise not_found("Workspace not found") from None
        raise
    return _out(m)


def _still_there(db: Session, workspace_id: uuid.UUID) -> bool:
    return (
        db.scalar(
            select(Workspace.id).where(Workspace.id == workspace_id, Workspace.deleted_at.is_(None))
        )
        is not None
    )


def delete_by_url(db: Session, access: Access, url: str) -> None:
    key = links.key_of(url)
    if key is None or links.workspace_of(key) != access.workspace.id:
        return
    m = db.scalar(
        select(MediaFile).where(
            MediaFile.storage_key == key, MediaFile.workspace_id == access.workspace.id
        )
    )
    if m is None:
        raise not_found("File not found")
    m.deleted_at = utcnow()
    db.commit()


def _copy_in(db: Session, access: Access, source: MediaFile) -> MediaFile:
    existing = db.scalar(
        select(MediaFile).where(
            MediaFile.workspace_id == access.workspace.id,
            MediaFile.sha256 == source.sha256,
            MediaFile.deleted_at.is_(None),
        )
    )
    if existing is not None:
        return existing
    _check_room(db, access, source.bytes)
    file_id = uuid.uuid4()
    key = f"{access.workspace.id}/{file_id}.{source.storage_key.rsplit('.', 1)[-1]}"
    get_storage().copy(source.storage_key, key)
    m = MediaFile(
        id=file_id,
        workspace_id=access.workspace.id,
        storage_key=key,
        content_type=source.content_type,
        bytes=source.bytes,
        sha256=source.sha256,
        created_by=access.user.id,
    )
    db.add(m)
    db.flush()
    return m


def _may_read(db: Session, access: Access, workspace_id: uuid.UUID) -> bool:
    try:
        membership(db, access.user, workspace_id)
    except HTTPException:
        return False
    return True


def adopt(db: Session, access: Access, content: Any) -> Any:
    content = links.plain(content)
    names: dict[str, str] = {}
    for key in links.keys_in(content):
        if links.workspace_of(key) == access.workspace.id:
            continue
        source = db.scalar(
            select(MediaFile).where(MediaFile.storage_key == key, MediaFile.deleted_at.is_(None))
        )
        if source is None or not _may_read(db, access, source.workspace_id):
            continue
        names[key] = _copy_in(db, access, source).storage_key
    return links.renamed(content, names) if names else content


def serve(db: Session, key: str, expires: int, signature: str) -> tuple[str, Any, int]:
    if not links.KEY.match(key) or not links.verify(key, expires, signature):
        raise not_found("This link has expired")
    if db.scalar(select(MediaFile.id).where(MediaFile.storage_key == key)) is None:
        raise not_found("File not found")
    remaining = max(60, expires - int(utcnow().timestamp()))
    storage = get_storage()
    direct = storage.direct_url(key, remaining)
    if direct is not None:
        return "redirect", direct, remaining
    found = storage.read(key)
    if found is None:
        raise not_found("File not found")
    return "bytes", found, remaining


def stored_keys(db: Session, workspace_ids: list[uuid.UUID]) -> list[str]:
    if not workspace_ids:
        return []
    db.execute(
        select(Workspace.id).where(Workspace.id.in_(workspace_ids)).with_for_update(of=Workspace)
    )
    return list(
        db.scalars(select(MediaFile.storage_key).where(MediaFile.workspace_id.in_(workspace_ids)))
    )


def remove_stored(db: Session, keys: list[str]) -> None:
    if not keys:
        return
    try:
        kept = set(db.scalars(select(MediaFile.storage_key).where(MediaFile.storage_key.in_(keys))))
        failed = get_storage().delete_many([key for key in keys if key not in kept])
    except Exception:
        log.exception("Could not remove stored files")
        failed = keys
    for key in failed:
        log.error("Could not remove the stored file %s", key)
