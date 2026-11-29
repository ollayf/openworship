from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel

from app.adapters import get_signin
from app.settings import get_settings

router = APIRouter(tags=["config"])


class ClientConfig(BaseModel):
    signin: Literal["local", "supabase"]
    liveChannel: Literal["local", "supabase"]
    supabaseUrl: str
    supabasePublishableKey: str
    providers: list[str]
    youversion: bool


@router.get("/config", response_model=ClientConfig)
def config() -> ClientConfig:
    s = get_settings()
    return ClientConfig(
        signin=s.adapter("signin"),
        liveChannel=s.adapter("live_channel"),
        supabaseUrl=s.supabase_url,
        supabasePublishableKey=s.supabase_publishable_key,
        providers=get_signin().providers(),
        youversion=bool(s.youversion_app_key),
    )
