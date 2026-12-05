import time
import uuid

import httpx
import jwt
import pytest

from app.adapters.live_channel.supabase import SupabaseLiveChannel
from app.adapters.signin.base import SignInError, SignInUnavailable
from app.adapters.signin.supabase import SupabaseSignIn
from app.adapters.storage.supabase import SupabaseStorage

# check-commit: fake-secret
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


def test_anonymous_viewers_cannot_sign_in_but_are_known_as_viewers():
    s = SupabaseSignIn(URL, SECRET)
    viewer = str(uuid.uuid4())
    anon = token(sub=viewer, email="", is_anonymous=True)
    with pytest.raises(SignInError):
        s.verify(anon)
    assert str(s.viewer(anon)) == viewer
    with pytest.raises(SignInError):
        s.viewer(token(exp=int(time.time()) - 10))


def test_listener_access_names_the_grant_and_carries_no_secret():
    access = SupabaseLiveChannel(URL, "sb_publishable_x", "sb_secret_y").listener_access(
        "screen-abc"
    )
    assert access == {
        "kind": "supabase",
        "url": URL,
        "publishableKey": "sb_publishable_x",
        "topic": "screen-abc",
        "grant": "/api/live/listen",
        "checkIn": "/api/live/check-in",
    }


def test_publish_sends_a_private_broadcast_with_the_secret_key(monkeypatch):
    sent = {}

    def fake_post(url, json, headers, timeout):
        sent.update(url=url, json=json, headers=headers)
        return httpx.Response(202)

    monkeypatch.setattr(httpx, "post", fake_post)
    SupabaseLiveChannel(URL, "sb_publishable_x", "sb_secret_y").publish(
        "screen-abc", "state", {"seq": 3}
    )
    assert sent["url"] == f"{URL}/realtime/v1/api/broadcast"
    msg = sent["json"]["messages"][0]
    assert msg == {"topic": "screen-abc", "event": "state", "payload": {"seq": 3}, "private": True}
    # check-commit: fake-secret
    assert sent["headers"] == {"apikey": "sb_secret_y"}


def test_legacy_service_key_is_also_sent_as_bearer(monkeypatch):
    sent = {}

    def fake_post(url, json, headers, timeout):
        sent.update(headers=headers)
        return httpx.Response(202)

    monkeypatch.setattr(httpx, "post", fake_post)
    SupabaseLiveChannel(URL, "anon", "eyJ.legacy.key").publish("t", "state", {})
    # check-commit: fake-secret
    assert sent["headers"] == {"apikey": "eyJ.legacy.key", "Authorization": "Bearer eyJ.legacy.key"}


def test_publish_failure_never_breaks_the_request(monkeypatch):
    def boom(*a, **k):
        raise httpx.ConnectError("down")

    monkeypatch.setattr(httpx, "post", boom)
    SupabaseLiveChannel(URL, "anon", "k").publish("t", "state", {})


def test_storage_upload_copy_and_signed_link(monkeypatch):
    st = SupabaseStorage(URL, "sb_secret_k", "media")
    seen = []

    def fake_post(url, content=None, json=None, headers=None, timeout=None):
        seen.append({"url": url, "json": json, "headers": headers, "size": len(content or b"")})
        if "/object/sign/" in url:
            body = {"signedURL": "/object/sign/media/ws/file.png?token=abc"}
            return httpx.Response(200, json=body, request=httpx.Request("POST", url))
        return httpx.Response(200, request=httpx.Request("POST", url))

    monkeypatch.setattr(httpx, "post", fake_post)
    st.put("ws/file.png", b"abc", "image/png")
    assert seen[0]["url"] == f"{URL}/storage/v1/object/media/ws/file.png"
    assert seen[0]["headers"]["Content-Type"] == "image/png" and seen[0]["size"] == 3
    st.copy("ws/file.png", "other/file.png")
    assert seen[1]["json"] == {
        "bucketId": "media",
        "sourceKey": "ws/file.png",
        "destinationKey": "other/file.png",
    }
    url = st.direct_url("ws/file.png", 3600)
    assert url == f"{URL}/storage/v1/object/sign/media/ws/file.png?token=abc"
    assert seen[2]["url"] == f"{URL}/storage/v1/object/sign/media/ws/file.png"
    assert seen[2]["json"] == {"expiresIn": 3600}
    assert st.read("ws/file.png") is None


def test_storage_signed_link_failure_gives_none(monkeypatch):
    def refused(url, **kw):
        return httpx.Response(400, json={"error": "nope"}, request=httpx.Request("POST", url))

    monkeypatch.setattr(httpx, "post", refused)
    assert SupabaseStorage(URL, "k", "media").direct_url("ws/file.png", 60) is None


def test_supabase_mode_wires_supabase_adapters(monkeypatch):
    from app import adapters
    from app.settings import get_settings

    for f in (get_settings, adapters.get_signin, adapters.get_live_channel, adapters.get_storage):
        f.cache_clear()
    monkeypatch.setenv("OW_MODE", "supabase")
    monkeypatch.setenv("OW_SUPABASE_URL", URL)
    monkeypatch.setenv("OW_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_x")
    monkeypatch.setenv("OW_SUPABASE_SECRET_KEY", "sb_secret_y")
    try:
        assert isinstance(adapters.get_signin(), SupabaseSignIn)
        assert isinstance(adapters.get_live_channel(), SupabaseLiveChannel)
        assert isinstance(adapters.get_storage(), SupabaseStorage)
        asked = {}

        def fake_delete(url, headers, timeout):
            asked.update(url=url, headers=headers)
            return httpx.Response(200, json={}, request=httpx.Request("DELETE", url))

        monkeypatch.setattr(httpx, "delete", fake_delete)
        gone = uuid.uuid4()
        adapters.get_signin().remove(gone)
        assert asked["url"] == f"{URL}/auth/v1/admin/users/{gone}"
        # check-commit: fake-secret
        assert asked["headers"] == {"apikey": "sb_secret_y"}
        from app.main import create_app

        app = create_app()
        paths = app.openapi()["paths"]
        assert "/api/dev/signin" not in paths
        from fastapi.testclient import TestClient

        unsigned = TestClient(app).get("/api/media/files/a/b.png")
        assert unsigned.json()["detail"] == "This link has expired"
    finally:
        monkeypatch.setenv("OW_MODE", "local")
        for f in (
            get_settings,
            adapters.get_signin,
            adapters.get_live_channel,
            adapters.get_storage,
        ):
            f.cache_clear()


def test_new_and_old_key_names_are_both_read(monkeypatch):
    from app.settings import Settings

    monkeypatch.setenv("OW_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_x")
    monkeypatch.setenv("OW_SUPABASE_SECRET_KEY", "sb_secret_y")
    s = Settings()
    assert (s.supabase_publishable_key, s.supabase_secret_key) == (
        "sb_publishable_x",
        "sb_secret_y",
    )
    monkeypatch.delenv("OW_SUPABASE_PUBLISHABLE_KEY")
    monkeypatch.delenv("OW_SUPABASE_SECRET_KEY")
    monkeypatch.setenv("OW_SUPABASE_ANON_KEY", "old-anon")
    monkeypatch.setenv("OW_SUPABASE_SERVICE_KEY", "old-service")
    s = Settings()
    assert (s.supabase_publishable_key, s.supabase_secret_key) == ("old-anon", "old-service")


def test_project_url_and_origin_are_trimmed_to_their_base(monkeypatch):
    from app.settings import Settings

    monkeypatch.setenv("OW_SUPABASE_URL", "https://abc.supabase.co/rest/v1/")
    monkeypatch.setenv("OW_PUBLIC_ORIGIN", "https://openworship.vercel.app/")
    s = Settings()
    assert s.supabase_url == "https://abc.supabase.co"
    assert s.public_origin == "https://openworship.vercel.app"


def test_providers_follow_the_supabase_switches(monkeypatch):
    calls = []

    def fake_get(url, headers, timeout):
        calls.append(url)
        body = {"external": {"google": True, "github": False, "discord": False, "email": True}}
        return httpx.Response(200, json=body, request=httpx.Request("GET", url))

    monkeypatch.setattr(httpx, "get", fake_get)
    s = SupabaseSignIn(URL, "", "sb_publishable_x")
    assert s.providers() == ["google"]
    assert s.providers() == ["google"]
    assert calls == [f"{URL}/auth/v1/settings"]


def test_providers_fall_back_to_all_when_supabase_is_unreachable(monkeypatch):
    def down(*a, **k):
        raise httpx.ConnectError("down")

    monkeypatch.setattr(httpx, "get", down)
    assert SupabaseSignIn(URL, "", "k").providers() == ["google", "discord", "github"]


def answers(monkeypatch, method, status):
    calls = []

    def fake(url, headers, timeout):
        calls.append({"url": url, "headers": headers})
        return httpx.Response(status, json={}, request=httpx.Request(method.upper(), url))

    monkeypatch.setattr(httpx, method, fake)
    return calls


def test_exists_asks_the_auth_admin_api_with_the_secret_key(monkeypatch):
    s = SupabaseSignIn(URL, SECRET, "sb_publishable_x", "sb_secret_y")
    person = uuid.uuid4()
    calls = answers(monkeypatch, "get", 200)
    assert s.exists(person) is True
    assert [c["url"] for c in calls] == [f"{URL}/auth/v1/admin/users/{person}"]
    # check-commit: fake-secret
    assert calls[0]["headers"] == {"apikey": "sb_secret_y"}
    answers(monkeypatch, "get", 404)
    assert s.exists(person) is False


def test_remove_deletes_the_person_at_the_auth_admin_api(monkeypatch):
    s = SupabaseSignIn(URL, SECRET, "sb_publishable_x", "eyJ.legacy.key")
    person = uuid.uuid4()
    calls = answers(monkeypatch, "delete", 200)
    s.remove(person)
    assert [c["url"] for c in calls] == [f"{URL}/auth/v1/admin/users/{person}"]
    legacy = "eyJ.legacy.key"
    assert calls[0]["headers"] == {"apikey": legacy, "Authorization": f"Bearer {legacy}"}


def test_removing_a_person_who_is_already_gone_is_not_a_failure(monkeypatch):
    answers(monkeypatch, "delete", 404)
    SupabaseSignIn(URL, SECRET, "", "sb_secret_y").remove(uuid.uuid4())


@pytest.mark.parametrize("status", [401, 403, 429, 500, 503])
def test_a_refusing_auth_server_is_unavailable_not_a_missing_person(monkeypatch, status):
    s = SupabaseSignIn(URL, SECRET, "", "sb_secret_y")
    answers(monkeypatch, "get", status)
    with pytest.raises(SignInUnavailable):
        s.exists(uuid.uuid4())
    answers(monkeypatch, "delete", status)
    with pytest.raises(SignInUnavailable):
        s.remove(uuid.uuid4())


def test_an_unreachable_auth_server_is_unavailable(monkeypatch):
    def down(*a, **k):
        raise httpx.ConnectTimeout("down")

    s = SupabaseSignIn(URL, SECRET, "", "sb_secret_y")
    monkeypatch.setattr(httpx, "get", down)
    with pytest.raises(SignInUnavailable):
        s.exists(uuid.uuid4())
    monkeypatch.setattr(httpx, "delete", down)
    with pytest.raises(SignInUnavailable):
        s.remove(uuid.uuid4())


def test_storage_removes_many_files_in_batches(monkeypatch):
    from app.adapters.storage.supabase import DELETE_BATCH

    sent = []

    def fake_request(method, url, json, headers, timeout):
        sent.append(
            {"method": method, "url": url, "prefixes": json["prefixes"], "headers": headers}
        )
        return httpx.Response(200, json=[], request=httpx.Request(method, url))

    monkeypatch.setattr(httpx, "request", fake_request)
    keys = [f"ws/{n}.png" for n in range(DELETE_BATCH + 1)]
    assert SupabaseStorage(URL, "eyJ.legacy.key", "media").delete_many(keys) == []
    assert [(s["method"], s["url"]) for s in sent] == [
        ("DELETE", f"{URL}/storage/v1/object/media")
    ] * 2
    assert sent[0]["prefixes"] == keys[:DELETE_BATCH] and sent[1]["prefixes"] == keys[DELETE_BATCH:]
    legacy = "eyJ.legacy.key"
    assert sent[0]["headers"] == {"apikey": legacy, "Authorization": f"Bearer {legacy}"}


def test_storage_names_the_files_it_could_not_remove(monkeypatch):
    def fake_request(method, url, json, headers, timeout):
        if "ws/bad.png" in json["prefixes"]:
            return httpx.Response(500, json={}, request=httpx.Request(method, url))
        if "ws/down.png" in json["prefixes"]:
            raise httpx.ConnectTimeout("down")
        return httpx.Response(200, json=[], request=httpx.Request(method, url))

    monkeypatch.setattr(httpx, "request", fake_request)
    monkeypatch.setattr("app.adapters.storage.supabase.DELETE_BATCH", 1)
    st = SupabaseStorage(URL, "k", "media")
    assert st.delete_many(["ws/ok.png", "ws/bad.png", "ws/down.png"]) == [
        "ws/bad.png",
        "ws/down.png",
    ]
    assert st.delete_many([]) == []
