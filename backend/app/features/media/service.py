import hashlib
import uuid

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.access import Access
from app.adapters import get_storage
from app.errors import bad_request, not_found
from app.features.media.models import MediaFile
from app.features.media.schemas import MediaOut, UsageOut
from app.models_common import utcnow
from app.settings import get_settings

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
        url=get_storage().public_url(m.storage_key),
        content_type=m.content_type,
        bytes=m.bytes,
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
    if usage(db, access).used + len(data) > settings.workspace_media_quota_bytes:
        raise HTTPException(
            413,
            {
                "message": "This workspace's storage is full. Delete unused media to make room.",
                "code": "quota",
            },
        )
    file_id = uuid.uuid4()
    key = f"{access.workspace.id}/{file_id}.{ALLOWED[content_type]}"
    get_storage().put(key, data, content_type)
    m = MediaFile(
        id=file_id,
        workspace_id=access.workspace.id,
        storage_key=key,
        content_type=content_type,
        bytes=len(data),
        sha256=digest,
        created_by=access.user.id,
    )
    db.add(m)
    db.commit()
    return _out(m)


def delete_by_url(db: Session, access: Access, url: str) -> None:
    key = get_storage().key_from_url(url)
    if key is None:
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
