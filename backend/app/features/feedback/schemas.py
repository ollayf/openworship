from typing import Literal

from pydantic import BaseModel, Field


class FeedbackIn(BaseModel):
    category: Literal["Encouragement", "Bug Fix", "Feature Request", "Language"]
    message: str = Field(min_length=1, max_length=5000)
    device: str = Field(default="", max_length=500)
