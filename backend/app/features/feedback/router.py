from fastapi import APIRouter

from app.access import CurrentUser, Db
from app.features.feedback import service
from app.features.feedback.schemas import FeedbackIn

router = APIRouter(tags=["feedback"])


@router.post("/feedback", status_code=204)
def submit(body: FeedbackIn, db: Db, user: CurrentUser) -> None:
    service.submit(db, user, body.category, body.message, body.device)


@router.delete("/feedback", status_code=204)
def withdraw(db: Db, user: CurrentUser) -> None:
    service.withdraw(db, user)
