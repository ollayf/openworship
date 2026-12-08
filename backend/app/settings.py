from functools import lru_cache
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

from pydantic import AliasChoices, BaseModel, Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent


class UsageLimits(BaseModel):
    minute: int = 60
    hour: int = 600
    day: int = 3000


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(BACKEND_DIR / ".env", BACKEND_DIR / ".env.local"),
        env_prefix="OW_",
        env_nested_delimiter="__",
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
    supabase_publishable_key: str = Field(
        default="",
        validation_alias=AliasChoices("OW_SUPABASE_PUBLISHABLE_KEY", "OW_SUPABASE_ANON_KEY"),
    )
    supabase_secret_key: str = Field(
        default="",
        validation_alias=AliasChoices("OW_SUPABASE_SECRET_KEY", "OW_SUPABASE_SERVICE_KEY"),
    )
    supabase_jwt_secret: str = ""
    listen_grant_hours: int = 12
    screen_connected_seconds: int = 45
    control_fresh_seconds: int = 30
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
    media_link_secret: str = ""
    media_link_hours: int = 12
    usage_limits: dict[str, UsageLimits] = Field(default_factory=lambda: {"agent": UsageLimits()})
    usage_keep_days: int = 90

    @property
    def resolved_media_link_secret(self) -> str:
        return self.media_link_secret or self.supabase_secret_key or self.local_jwt_secret

    @field_validator("supabase_url", "public_origin")
    @classmethod
    def _base_url(cls, value: str) -> str:
        parts = urlsplit(value.strip())
        return f"{parts.scheme}://{parts.netloc}" if parts.scheme and parts.netloc else value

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
