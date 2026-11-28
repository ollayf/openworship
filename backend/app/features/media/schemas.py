import uuid

from pydantic import BaseModel


class MediaOut(BaseModel):
    id: uuid.UUID
    url: str
    content_type: str
    bytes: int


class UsageOut(BaseModel):
    used: int
    quota: int


class MediaDelete(BaseModel):
    url: str
