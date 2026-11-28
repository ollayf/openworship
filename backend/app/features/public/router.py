from fastapi import APIRouter, Response

from app.access import Db
from app.features.public import service
from app.features.public.schemas import FollowView, ScreenView

router = APIRouter(prefix="/public", tags=["public"])


@router.get("/screens/{code}", response_model=ScreenView)
def screen(code: str, db: Db, response: Response) -> ScreenView:
    response.headers["Cache-Control"] = "no-store"
    return service.screen(db, code)


@router.get("/follow/{code}", response_model=FollowView)
def follow(code: str, db: Db, response: Response) -> FollowView:
    response.headers["Cache-Control"] = "no-store"
    return service.follow(db, code)
