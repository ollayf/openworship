import logging
import math
import time
import uuid
from dataclasses import dataclass
from datetime import timedelta
from typing import Literal

from fastapi import HTTPException
from sqlalchemy import func, insert, literal, select
from sqlalchemy.orm import Session

from app.db import get_engine
from app.features.usage.models import UsageLine
from app.settings import get_settings

Outcome = Literal["ok", "refused", "error"]

WINDOWS = {
    "minute": timedelta(minutes=1),
    "hour": timedelta(hours=1),
    "day": timedelta(days=1),
}
LONGEST = max(WINDOWS.values())
MESSAGE_LENGTH = 500
LABEL_LENGTH = 100
LARGEST = 2**31 - 1

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class Call:
    user_id: uuid.UUID
    kind: str
    name: str
    key_id: uuid.UUID | None = None
    workspace_id: uuid.UUID | None = None
    among: tuple[str, ...] = ()


def wait_words(seconds: int) -> str:
    if seconds < 60:
        return f"{seconds} second{'' if seconds == 1 else 's'}"
    minutes = math.ceil(seconds / 60)
    return f"{minutes} minute{'' if minutes == 1 else 's'}"


def check(call: Call) -> None:
    limits = get_settings().usage_limits.get(call.kind)
    if limits is None:
        return
    started = time.perf_counter()
    counted = (
        UsageLine.user_id == call.user_id,
        UsageLine.kind == call.kind,
        UsageLine.outcome != "refused",
        *((UsageLine.name.in_(call.among),) if call.among else ()),
    )
    since = {w: func.now() - literal(span) for w, span in WINDOWS.items()}
    with Session(get_engine()) as db:
        counts = db.execute(
            select(*(func.count().filter(UsageLine.at > since[w]).label(w) for w in WINDOWS)).where(
                *counted, UsageLine.at > func.now() - literal(LONGEST)
            )
        ).one()
        waits = [
            _wait(db, counted, since[w], WINDOWS[w], getattr(counts, w) - getattr(limits, w))
            for w in WINDOWS
            if getattr(counts, w) >= getattr(limits, w)
        ]
    if not waits:
        return
    retry_after = max(waits)
    record(call, "refused", round((time.perf_counter() - started) * 1000))
    raise HTTPException(
        429,
        {
            "message": f"Too many calls. Please try again in {wait_words(retry_after)}",
            "retry_after": retry_after,
        },
        headers={"Retry-After": str(retry_after)},
    )


def _wait(db: Session, counted: tuple, since, span: timedelta, over: int) -> int:
    seconds = db.scalar(
        select(func.extract("epoch", UsageLine.at + literal(span) - func.now()))
        .where(*counted, UsageLine.at > since)
        .order_by(UsageLine.at)
        .offset(over)
        .limit(1)
    )
    return max(1, math.ceil(seconds or 0))


def record(
    call: Call,
    outcome: Outcome,
    ms: int,
    size: int = 0,
    error_kind: str | None = None,
    error_message: str | None = None,
    error_field: str | None = None,
) -> None:
    try:
        with Session(get_engine()) as db:
            db.execute(
                insert(UsageLine).values(
                    user_id=call.user_id,
                    key_id=call.key_id,
                    workspace_id=call.workspace_id,
                    kind=call.kind[:LABEL_LENGTH],
                    name=call.name[:LABEL_LENGTH],
                    outcome=outcome,
                    ms=_clamp(ms),
                    size=_clamp(size),
                    error_kind=_cut(error_kind, LABEL_LENGTH),
                    error_message=_cut(error_message, MESSAGE_LENGTH),
                    error_field=_cut(error_field, LABEL_LENGTH),
                )
            )
            db.commit()
    except Exception:
        log.exception("Could not write a usage line for %s %s", call.kind, call.name)


def _cut(value: str | None, length: int) -> str | None:
    return None if value is None else str(value)[:length]


def _clamp(value: int) -> int:
    return min(max(0, int(value)), LARGEST)
