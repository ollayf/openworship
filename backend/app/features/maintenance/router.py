import secrets
from typing import Annotated

from fastapi import APIRouter, Header, HTTPException

from app.access import Db
from app.features.maintenance import service
from app.settings import get_settings

router = APIRouter(prefix="/maintenance", tags=["maintenance"], include_in_schema=False)


@router.get("/purge")
def purge(db: Db, authorization: Annotated[str | None, Header()] = None) -> dict[str, int]:
    secret = get_settings().cron_secret
    if not secret or not secrets.compare_digest(authorization or "", f"Bearer {secret}"):
        raise HTTPException(401)
    return service.purge(db)
