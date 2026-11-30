import uuid
from dataclasses import dataclass
from typing import Literal

Outcome = Literal["ok", "refused", "error"]


@dataclass(frozen=True)
class Call:
    user_id: uuid.UUID
    kind: str
    name: str
    key_id: uuid.UUID | None = None
    workspace_id: uuid.UUID | None = None


def check(call: Call) -> None:
    return None


def record(
    call: Call,
    outcome: Outcome,
    ms: int,
    size: int = 0,
    error_kind: str | None = None,
    error_message: str | None = None,
    error_field: str | None = None,
) -> None:
    return None
