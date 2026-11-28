from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel

from app.settings import get_settings

router = APIRouter(tags=["config"])


class ClientConfig(BaseModel):
    signin: Literal["local", "supabase"]
    liveChannel: Literal["local", "supabase"]
    supabaseUrl: str
    supabaseAnonKey: str
    providers: list[str]
    youversion: bool


@router.get("/config", response_model=ClientConfig)
def config() -> ClientConfig:
    s = get_settings()
    return ClientConfig(
        signin=s.adapter("signin"),
        liveChannel=s.adapter("live_channel"),
        supabaseUrl=s.supabase_url,
        supabaseAnonKey=s.supabase_anon_key,
        providers=["google", "discord", "github"],
        youversion=bool(s.youversion_app_key),
    )
