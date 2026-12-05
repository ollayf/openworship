from conftest import song
from fastapi.testclient import TestClient


def make_set(person, n=2):
    ws = person.personal
    items = [
        person.post(f"/api/workspaces/{ws}/items", json=song(f"Song {i}")).json() for i in range(n)
    ]
    entries = [{"item_id": i["id"]} for i in items]
    s = person.post(f"/api/workspaces/{ws}/sets", json={"title": "Sunday", "entries": entries})
    return s.json(), items


def test_set_entries_and_versions(ada):
    s, items = make_set(ada)
    assert [e["item_id"] for e in s["entries"]] == [i["id"] for i in items]
    entries = [
        {"id": s["entries"][1]["id"], "item_id": items[1]["id"], "hidden_sections": ["Verse 1"]},
        {"id": s["entries"][0]["id"], "item_id": items[0]["id"], "arrangement": ["v1", "v1"]},
        {"item_id": items[0]["id"]},
    ]
    saved = ada.put(
        f"/api/sets/{s['id']}", json={"title": "Sunday AM", "entries": entries, "version": 1}
    ).json()
    assert saved["version"] == 2
    assert [e["item_id"] for e in saved["entries"]] == [
        items[1]["id"],
        items[0]["id"],
        items[0]["id"],
    ]
    assert saved["entries"][0]["id"] == s["entries"][1]["id"]
    assert saved["entries"][0]["hidden_sections"] == ["Verse 1"]
    assert saved["entries"][1]["arrangement"] == ["v1", "v1"]
    stale = ada.put(f"/api/sets/{s['id']}", json={"title": "x", "entries": [], "version": 1})
    assert stale.status_code == 409
    detail = ada.get(f"/api/sets/{s['id']}").json()
    assert {i["id"] for i in detail["items"]} == {i["id"] for i in items}


def test_set_refuses_item_from_another_workspace(ada, ben):
    other = ben.post(f"/api/workspaces/{ben.personal}/items", json=song()).json()
    r = ada.post(
        f"/api/workspaces/{ada.personal}/sets",
        json={"title": "x", "entries": [{"item_id": other["id"]}]},
    )
    assert r.status_code == 400


def test_deleted_item_drops_out_of_set(ada):
    s, items = make_set(ada)
    ada.delete(f"/api/items/{items[0]['id']}")
    assert [e["item_id"] for e in ada.get(f"/api/sets/{s['id']}").json()["entries"]] == [
        items[1]["id"]
    ]
    ada.post(f"/api/items/{items[0]['id']}/restore")
    assert len(ada.get(f"/api/sets/{s['id']}").json()["entries"]) == 2


def test_live_session_screen_flow(ada, client):
    s, items = make_set(ada)
    live = ada.post(f"/api/sets/{s['id']}/live").json()
    assert live["screen_url"] == f"http://ow.test/screen/{live['screen_code']}"
    assert ada.post(f"/api/sets/{s['id']}/live").json()["id"] == live["id"]
    code = live["screen_code"]
    view = client.get(f"/api/public/screens/{code}").json()
    assert view["live"]["seq"] == 0
    assert len(view["set"]["items"]) == 2
    assert view["channel"]["topic"] == f"screen-{code}"

    state = {"entryId": s["entries"][0]["id"], "setId": items[0]["id"], "slideId": "s1"}
    r = ada.put(f"/api/live/{live['id']}/state", json={"seq": 2, "state": state}).json()
    assert r["seq"] == 2
    late = ada.put(f"/api/live/{live['id']}/state", json={"seq": 1, "state": {"slideId": "old"}})
    assert late.json()["state"]["slideId"] == "s1"
    assert client.get(f"/api/public/screens/{code}").json()["live"]["state"]["slideId"] == "s1"
    bad = ada.put(f"/api/live/{live['id']}/state", json={"seq": 3, "state": {"hack": 1}})
    assert bad.status_code == 422

    ada.post(f"/api/live/{live['id']}/end")
    assert client.get(f"/api/public/screens/{code}").status_code == 404
    again = ada.put(f"/api/live/{live['id']}/state", json={"seq": 9, "state": state})
    assert again.status_code == 410
    new = ada.post(f"/api/sets/{s['id']}/live").json()
    assert new["screen_code"] != code


def test_live_session_ends_after_six_idle_hours(ada, client):
    from datetime import timedelta

    from sqlalchemy import text

    from app.db import get_engine

    s, _ = make_set(ada)
    live = ada.post(f"/api/sets/{s['id']}/live").json()
    with get_engine().begin() as conn:
        conn.execute(
            text("update live_sessions set last_change_at = now() - :d"),
            {"d": timedelta(hours=6, minutes=1)},
        )
    assert client.get(f"/api/public/screens/{live['screen_code']}").status_code == 404
    assert ada.get(f"/api/sets/{s['id']}").json()["live"] is None


def test_other_people_cannot_operate(ada, ben):
    s, _ = make_set(ada)
    live = ada.post(f"/api/sets/{s['id']}/live").json()
    assert ben.put(f"/api/live/{live['id']}/state", json={"seq": 1, "state": {}}).status_code == 404
    assert ben.post(f"/api/live/{live['id']}/end").status_code == 404
    assert ben.post(f"/api/sets/{s['id']}/live").status_code == 404


def test_screens_receive_pushes_and_cannot_send(ada, app):
    s, items = make_set(ada)
    live = ada.post(f"/api/sets/{s['id']}/live").json()
    topic = f"screen-{live['screen_code']}"
    with TestClient(app) as c2:
        with c2.websocket_connect(f"/api/live-channel?topic={topic}") as ws:
            ws.send_text('{"event":"state","payload":{"seq":99}}')
            r = c2.put(
                f"/api/live/{live['id']}/state",
                headers=ada.headers,
                json={"seq": 1, "state": {"slideId": "s1"}},
            )
            assert r.status_code == 200
            msg = ws.receive_json()
            assert msg == {
                "event": "state",
                "payload": {
                    "seq": 1,
                    "state": {"slideId": "s1", "blackout": False, "clear": False},
                },
            }
            again = c2.get(f"/api/public/screens/{live['screen_code']}").json()
            assert again["live"]["seq"] == 1
            item = items[0]
            c2.put(
                f"/api/items/{item['id']}",
                headers=ada.headers,
                json={"title": "New", "content": item["content"], "version": 1},
            )
            assert ws.receive_json()["event"] == "content"


def test_set_link_follower(ada, client):
    s, _ = make_set(ada)
    assert ada.get(f"/api/sets/{s['id']}").json()["link"] is None
    link = ada.put(f"/api/sets/{s['id']}/link").json()
    assert link["url"].endswith(f"/follow/{link['code']}")
    view = client.get(f"/api/public/follow/{link['code']}").json()
    assert view["live"] is None and len(view["set"]["entries"]) == 2
    live = ada.post(f"/api/sets/{s['id']}/live").json()
    ada.put(f"/api/live/{live['id']}/state", json={"seq": 1, "state": {"slideId": "s1"}})
    assert client.get(f"/api/public/follow/{link['code']}").json()["live"]["seq"] == 1
    replaced = ada.put(f"/api/sets/{s['id']}/link", params={"replace": True}).json()
    assert replaced["code"] != link["code"]
    assert client.get(f"/api/public/follow/{link['code']}").status_code == 404
    ada.delete(f"/api/sets/{s['id']}/link")
    assert client.get(f"/api/public/follow/{replaced['code']}").status_code == 404


def test_public_routes_only_read(app):
    paths = app.openapi()["paths"]
    public = {p: ops for p, ops in paths.items() if p.startswith("/api/public")}
    assert public and all(set(ops) == {"get"} for ops in public.values())


def test_set_delete_ends_live_and_restore(ada, client):
    s, _ = make_set(ada)
    live = ada.post(f"/api/sets/{s['id']}/live").json()
    ada.delete(f"/api/sets/{s['id']}")
    assert client.get(f"/api/public/screens/{live['screen_code']}").status_code == 404
    assert [x["id"] for x in ada.get(f"/api/workspaces/{ada.personal}/trash/sets").json()] == [
        s["id"]
    ]
    assert ada.post(f"/api/sets/{s['id']}/restore").json()["deleted_at"] is None


def test_screen_count(ada, app):
    s, _ = make_set(ada)
    live = ada.post(f"/api/sets/{s['id']}/live").json()
    assert live["screens"] == 0
    with TestClient(app) as c2:
        with c2.websocket_connect(f"/api/live-channel?topic=screen-{live['screen_code']}"):
            got = c2.get(f"/api/live/{live['id']}", headers=ada.headers).json()
            assert got["screens"] == 1


def test_viewers_get_a_listen_grant_only_for_open_links(ada, client):
    from sqlalchemy import text

    from app.adapters import get_signin
    from app.db import get_engine

    s, _ = make_set(ada)
    code = ada.post(f"/api/sets/{s['id']}/live").json()["screen_code"]
    viewer = get_signin().issue("viewer@example.test", "")
    bearer = {"Authorization": f"Bearer {viewer}"}
    topic = f"screen-{code}"
    assert client.post("/api/live/listen", json={"topic": topic}).status_code == 401
    bad = {"Authorization": "Bearer nope"}
    assert client.post("/api/live/listen", json={"topic": topic}, headers=bad).status_code == 401
    assert client.post("/api/live/listen", json={"topic": topic}, headers=bearer).status_code == 204
    assert client.post("/api/live/listen", json={"topic": topic}, headers=bearer).status_code == 204
    closed = client.post("/api/live/listen", json={"topic": "screen-nope"}, headers=bearer)
    assert closed.status_code == 404
    odd = client.post("/api/live/listen", json={"topic": "items-x"}, headers=bearer)
    assert odd.status_code == 404
    with get_engine().connect() as conn:
        rows = conn.execute(text("select topic from listener_grants")).scalars().all()
    assert rows == [topic]


def test_screen_and_set_links_stop_when_their_group_is_deleted(ada, client):
    g = ada.post("/api/workspaces", json={"name": "Band"}).json()["id"]
    item = ada.post(f"/api/workspaces/{g}/items", json=song()).json()
    s = ada.post(
        f"/api/workspaces/{g}/sets", json={"title": "Sunday", "entries": [{"item_id": item["id"]}]}
    ).json()
    link = ada.put(f"/api/sets/{s['id']}/link").json()
    code = ada.post(f"/api/sets/{s['id']}/live").json()["screen_code"]
    assert client.get(f"/api/public/screens/{code}").status_code == 200
    assert client.get(f"/api/public/follow/{link['code']}").status_code == 200

    assert ada.delete(f"/api/workspaces/{g}").status_code == 204
    screen = client.get(f"/api/public/screens/{code}")
    follow = client.get(f"/api/public/follow/{link['code']}")
    assert screen.status_code == 404 and follow.status_code == 404
    assert "deleted" in screen.json()["detail"] and "deleted" in follow.json()["detail"]
    assert "Sunday" not in screen.text + follow.text
