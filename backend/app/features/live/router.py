import uuid
from typing import Annotated

from fastapi import APIRouter, Header

from app.access import CurrentUser, Db
from app.features.live import service
from app.features.live.schemas import ListenIn, LiveOut, StateReport

router = APIRouter(tags=["live"])


@router.post("/sets/{set_id}/live", response_model=LiveOut)
def start(set_id: uuid.UUID, db: Db, user: CurrentUser) -> LiveOut:
    return service.start(db, user, set_id)


@router.get("/sets/{set_id}/live", response_model=LiveOut | None)
def current(set_id: uuid.UUID, db: Db, user: CurrentUser) -> LiveOut | None:
    return service.current(db, user, set_id)


@router.get("/live/{live_id}", response_model=LiveOut)
def get_live(live_id: uuid.UUID, db: Db, user: CurrentUser) -> LiveOut:
    return service.get(db, user, live_id)


@router.put("/live/{live_id}/state", response_model=LiveOut)
def report(live_id: uuid.UUID, body: StateReport, db: Db, user: CurrentUser) -> LiveOut:
    return service.report(db, user, live_id, body.seq, body.state)


@router.post("/live/{live_id}/end", response_model=LiveOut)
def end(live_id: uuid.UUID, db: Db, user: CurrentUser) -> LiveOut:
    return service.end(db, user, live_id)


@router.post("/live/listen", status_code=204)
def listen(body: ListenIn, db: Db, authorization: Annotated[str | None, Header()] = None) -> None:
    service.grant_listener(db, authorization, body.topic)


@router.post("/live/check-in", status_code=204)
def check_in(body: ListenIn, db: Db, authorization: Annotated[str | None, Header()] = None) -> None:
    service.check_in(db, authorization, body.topic)
