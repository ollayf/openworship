from typing import Any, Literal

from pydantic import BaseModel


class ImportIn(BaseModel):
    file: dict[str, Any]
    mode: Literal["merge", "replace"] = "merge"


class ImportOut(BaseModel):
    items: int
    sets: int
    skipped: list[str]
