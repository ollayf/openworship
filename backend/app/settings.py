from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(BACKEND_DIR / ".env", BACKEND_DIR / ".env.local"),
        env_prefix="OW_",
        extra="ignore",
    )

    mode: Literal["local", "supabase"] = "local"
    database_url: str = ""
    signin: Literal["", "local", "supabase"] = ""
    live_channel: Literal["", "local", "supabase"] = ""
    storage: Literal["", "local", "supabase"] = ""
    local_jwt_secret: str = "local-only-secret-change-me-0123456789abcdef"
    media_dir: Path = BACKEND_DIR / ".data" / "media"
    supabase_url: str = ""
    supabase_anon_key: str = ""
    supabase_service_key: str = ""
    supabase_jwt_secret: str = ""
    supabase_bucket: str = "media"
    public_origin: str = "http://localhost:5173"
    workspace_media_quota_bytes: int = 200 * 1024 * 1024
    max_upload_bytes: int = 50 * 1024 * 1024
    live_idle_hours: int = 6
    trash_days: int = 30
    youversion_app_key: str = ""
    cron_secret: str = Field(
        default="", validation_alias=AliasChoices("OW_CRON_SECRET", "CRON_SECRET")
    )
    sentry_dsn: str = ""

    def adapter(self, name: Literal["signin", "live_channel", "storage"]) -> str:
        return getattr(self, name) or self.mode

    @property
    def resolved_database_url(self) -> str:
        if self.database_url:
            return self.database_url
        sock = BACKEND_DIR / ".data" / "pg"
        return f"postgresql+psycopg://postgres@/openworship?host={sock}"


@lru_cache
def get_settings() -> Settings:
    return Settings()
