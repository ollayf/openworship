from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.features.feedback.models import Feedback
from app.features.workspaces.models import User


def submit(db: Session, user: User, category: str, message: str, device: str) -> None:
    db.add(Feedback(user_id=user.id, category=category, message=message.strip(), device=device))
    db.commit()


def withdraw(db: Session, user: User) -> None:
    db.execute(delete(Feedback).where(Feedback.user_id == user.id))
    db.commit()
