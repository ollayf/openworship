import httpx
import pytest
from conftest import song
from sqlalchemy import text

from app.adapters import get_signin
from app.adapters.live_channel.supabase import SupabaseLiveChannel
from app.db import get_engine
from app.features.live import service as live_service


@pytest.fixture
def supabase_channel(monkeypatch):
    monkeypatch.setattr(httpx, "post", lambda *a, **k: httpx.Response(202))
    channel = SupabaseLiveChannel("https://example.supabase.co", "sb_publishable_x", "sb_secret_y")
    monkeypatch.setattr(live_service, "get_live_channel", lambda: channel)
    return channel


def go_live(person):
    ws = person.personal
    item = person.post(f"/api/workspaces/{ws}/items", json=song()).json()
    s = person.post(
        f"/api/workspaces/{ws}/sets", json={"title": "Sunday", "entries": [{"item_id": item["id"]}]}
    ).json()
    live = person.post(f"/api/sets/{s['id']}/live").json()
    return s, live


def viewer(email):
    return {"Authorization": f"Bearer {get_signin().issue(email, '')}"}


def screens(person, live):
    return person.get(f"/api/live/{live['id']}").json()["screens"]


def shift(column, seconds, topic):
    with get_engine().begin() as conn:
        conn.execute(
            text(
                f"update listener_grants set {column} = now() - make_interval(secs => :s) "
                "where topic = :t"
            ),
            {"s": seconds, "t": topic},
        )


def test_the_supabase_channel_cannot_count_its_listeners(supabase_channel):
    assert not hasattr(supabase_channel, "listener_count")
    assert supabase_channel.listener_access("screen-abc")["checkIn"] == "/api/live/check-in"


def test_a_screen_that_checked_in_counts(ada, client, supabase_channel):
    _, live = go_live(ada)
    topic = f"screen-{live['screen_code']}"
    tv = viewer("tv@example.test")
    assert live["screens"] == 0
    assert client.post("/api/live/listen", json={"topic": topic}, headers=tv).status_code == 204
    assert screens(ada, live) == 0
    assert client.post("/api/live/check-in", json={"topic": topic}, headers=tv).status_code == 204
    assert screens(ada, live) == 1
    assert client.post("/api/live/check-in", json={"topic": topic}, headers=tv).status_code == 204
    assert screens(ada, live) == 1
    second = viewer("tv2@example.test")
    client.post("/api/live/listen", json={"topic": topic}, headers=second)
    client.post("/api/live/check-in", json={"topic": topic}, headers=second)
    assert screens(ada, live) == 2


def test_a_screen_silent_for_more_than_45_seconds_does_not_count(ada, client, supabase_channel):
    _, live = go_live(ada)
    topic = f"screen-{live['screen_code']}"
    tv = viewer("tv@example.test")
    client.post("/api/live/listen", json={"topic": topic}, headers=tv)
    client.post("/api/live/check-in", json={"topic": topic}, headers=tv)
    shift("checked_in_at", 40, topic)
    assert screens(ada, live) == 1
    shift("checked_in_at", 46, topic)
    assert screens(ada, live) == 0
    client.post("/api/live/check-in", json={"topic": topic}, headers=tv)
    assert screens(ada, live) == 1


def test_a_follower_does_not_count_as_a_screen(ada, client, supabase_channel):
    s, live = go_live(ada)
    code = ada.put(f"/api/sets/{s['id']}/link").json()["code"]
    topic = f"follow-{code}"
    phone = viewer("follower@example.test")
    assert client.post("/api/live/listen", json={"topic": topic}, headers=phone).status_code == 204
    refused = client.post("/api/live/check-in", json={"topic": topic}, headers=phone)
    assert refused.status_code == 404
    shift("checked_in_at", 0, topic)
    assert screens(ada, live) == 0


def test_nobody_checks_in_with_someone_elses_grant_or_an_expired_one(ada, client, supabase_channel):
    _, live = go_live(ada)
    topic = f"screen-{live['screen_code']}"
    tv = viewer("tv@example.test")
    client.post("/api/live/listen", json={"topic": topic}, headers=tv)
    assert client.post("/api/live/check-in", json={"topic": topic}).status_code == 401
    bad = {"Authorization": "Bearer nope"}
    assert client.post("/api/live/check-in", json={"topic": topic}, headers=bad).status_code == 401
    stranger = viewer("stranger@example.test")
    refused = client.post("/api/live/check-in", json={"topic": topic}, headers=stranger)
    assert refused.status_code == 403
    assert screens(ada, live) == 0
    shift("expires_at", 1, topic)
    assert client.post("/api/live/check-in", json={"topic": topic}, headers=tv).status_code == 403
    assert screens(ada, live) == 0


def test_an_expired_grant_that_checked_in_does_not_count(ada, client, supabase_channel):
    _, live = go_live(ada)
    topic = f"screen-{live['screen_code']}"
    tv = viewer("tv@example.test")
    client.post("/api/live/listen", json={"topic": topic}, headers=tv)
    client.post("/api/live/check-in", json={"topic": topic}, headers=tv)
    shift("expires_at", 1, topic)
    assert screens(ada, live) == 0


def test_check_in_stops_working_when_the_live_session_ends(ada, client, supabase_channel):
    _, live = go_live(ada)
    topic = f"screen-{live['screen_code']}"
    tv = viewer("tv@example.test")
    client.post("/api/live/listen", json={"topic": topic}, headers=tv)
    ada.post(f"/api/live/{live['id']}/end")
    assert client.post("/api/live/check-in", json={"topic": topic}, headers=tv).status_code == 404


def test_screens_of_one_session_do_not_count_for_another(ada, client, supabase_channel):
    _, first = go_live(ada)
    _, second = go_live(ada)
    topic = f"screen-{first['screen_code']}"
    tv = viewer("tv@example.test")
    client.post("/api/live/listen", json={"topic": topic}, headers=tv)
    client.post("/api/live/check-in", json={"topic": topic}, headers=tv)
    assert screens(ada, first) == 1
    assert screens(ada, second) == 0
