import time
import uuid

import httpx
import jwt
import pytest

from app.adapters.live_channel.supabase import SupabaseLiveChannel
from app.adapters.signin.base import SignInError
from app.adapters.signin.supabase import SupabaseSignIn
from app.adapters.storage.supabase import SupabaseStorage

SECRET = "super-secret-jwt-token-with-at-least-32-characters"
URL = "https://example.supabase.co"


def token(**claims):
    now = int(time.time())
    base = {
        "sub": str(uuid.uuid4()),
        "email": "Ada@Example.com",
        "aud": "authenticated",
        "role": "authenticated",
        "iat": now,
        "exp": now + 600,
        "user_metadata": {"full_name": "Ada L"},
    }
    return jwt.encode({**base, **claims}, SECRET, algorithm="HS256")


def test_signin_verifies_supabase_tokens():
    s = SupabaseSignIn(URL, SECRET)
    ident = s.verify(token())
    assert ident.email == "ada@example.com" and ident.name == "Ada L"


def test_signin_refuses_bad_tokens():
    s = SupabaseSignIn(URL, SECRET)
    with pytest.raises(SignInError):
        s.verify(token(exp=int(time.time()) - 10))
    with pytest.raises(SignInError):
        s.verify(token(aud="anon"))
    with pytest.raises(SignInError):
        s.verify(
            jwt.encode({"sub": "x"}, "wrong-secret-wrong-secret-wrong-secret!!", algorithm="HS256")
        )
    with pytest.raises(SignInError):
        s.verify(token(email=""))


def test_listener_pass_cannot_sign_in_and_only_listens():
    ch = SupabaseLiveChannel(URL, "anon", "service", SECRET)
    access = ch.listener_access("screen-abc")
    assert access["kind"] == "supabase" and access["topic"] == "screen-abc"
    claims = jwt.decode(access["token"], SECRET, algorithms=["HS256"], audience="authenticated")
    assert claims["ow_listener"] is True and claims["ow_topic"] == "screen-abc"
    assert claims["exp"] - claims["iat"] <= 12 * 3600
    with pytest.raises(SignInError):
        SupabaseSignIn(URL, SECRET).verify(access["token"])


def test_publish_sends_a_private_broadcast_with_the_service_key(monkeypatch):
    sent = {}

    def fake_post(url, json, headers, timeout):
        sent.update(url=url, json=json, headers=headers)
        return httpx.Response(202)

    monkeypatch.setattr(httpx, "post", fake_post)
    SupabaseLiveChannel(URL, "anon", "service-key", SECRET).publish(
        "screen-abc", "state", {"seq": 3}
    )
    assert sent["url"] == f"{URL}/realtime/v1/api/broadcast"
    msg = sent["json"]["messages"][0]
    assert msg == {"topic": "screen-abc", "event": "state", "payload": {"seq": 3}, "private": True}
    assert sent["headers"]["Authorization"] == "Bearer service-key"


def test_publish_failure_never_breaks_the_request(monkeypatch):
    def boom(*a, **k):
        raise httpx.ConnectError("down")

    monkeypatch.setattr(httpx, "post", boom)
    SupabaseLiveChannel(URL, "anon", "k", SECRET).publish("t", "state", {})


def test_storage_urls_round_trip_and_upload(monkeypatch):
    st = SupabaseStorage(URL, "service-key", "media")
    url = st.public_url("ws/file.png")
    assert url == f"{URL}/storage/v1/object/public/media/ws/file.png"
    assert st.key_from_url(url) == "ws/file.png"
    assert st.key_from_url("https://elsewhere.test/x.png") is None
    seen = {}

    def fake_post(url, content, headers, timeout):
        seen.update(url=url, headers=headers, size=len(content))
        return httpx.Response(200, request=httpx.Request("POST", url))

    monkeypatch.setattr(httpx, "post", fake_post)
    st.put("ws/file.png", b"abc", "image/png")
    assert seen["url"] == f"{URL}/storage/v1/object/media/ws/file.png"
    assert seen["headers"]["Content-Type"] == "image/png" and seen["size"] == 3


def test_supabase_mode_wires_supabase_adapters(monkeypatch):
    from app import adapters
    from app.settings import get_settings

    for f in (get_settings, adapters.get_signin, adapters.get_live_channel, adapters.get_storage):
        f.cache_clear()
    monkeypatch.setenv("OW_MODE", "supabase")
    monkeypatch.setenv("OW_SUPABASE_URL", URL)
    monkeypatch.setenv("OW_SUPABASE_JWT_SECRET", SECRET)
    try:
        assert isinstance(adapters.get_signin(), SupabaseSignIn)
        assert isinstance(adapters.get_live_channel(), SupabaseLiveChannel)
        assert isinstance(adapters.get_storage(), SupabaseStorage)
        from app.main import create_app

        paths = create_app().openapi()["paths"]
        assert "/api/dev/signin" not in paths
    finally:
        monkeypatch.setenv("OW_MODE", "local")
        for f in (
            get_settings,
            adapters.get_signin,
            adapters.get_live_channel,
            adapters.get_storage,
        ):
            f.cache_clear()
