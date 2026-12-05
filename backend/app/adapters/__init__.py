from functools import lru_cache

from app.adapters.live_channel.base import LiveChannel
from app.adapters.signin.base import SignIn
from app.adapters.storage.base import Storage
from app.settings import get_settings


@lru_cache
def get_signin() -> SignIn:
    s = get_settings()
    if s.adapter("signin") == "supabase":
        from app.adapters.signin.supabase import SupabaseSignIn

        return SupabaseSignIn(
            s.supabase_url, s.supabase_jwt_secret, s.supabase_publishable_key, s.supabase_secret_key
        )
    from app.adapters.signin.local import LocalSignIn

    return LocalSignIn(s.local_jwt_secret)


@lru_cache
def get_live_channel() -> LiveChannel:
    s = get_settings()
    if s.adapter("live_channel") == "supabase":
        from app.adapters.live_channel.supabase import SupabaseLiveChannel

        return SupabaseLiveChannel(
            s.supabase_url, s.supabase_publishable_key, s.supabase_secret_key
        )
    from app.adapters.live_channel.local import LocalLiveChannel

    return LocalLiveChannel()


@lru_cache
def get_storage() -> Storage:
    s = get_settings()
    if s.adapter("storage") == "supabase":
        from app.adapters.storage.supabase import SupabaseStorage

        return SupabaseStorage(s.supabase_url, s.supabase_secret_key, s.supabase_bucket)
    from app.adapters.storage.local import LocalStorage

    return LocalStorage(s.media_dir)
