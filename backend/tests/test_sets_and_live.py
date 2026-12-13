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
    assert live["projection_url"] == f"http://ow.test/projection/{live['projection_code']}"
    assert ada.post(f"/api/sets/{s['id']}/live").json()["id"] == live["id"]
    code = live["projection_code"]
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
    assert new["projection_code"] != code


def test_live_session_ends_after_four_idle_hours(ada, client):
    from datetime import timedelta

    from sqlalchemy import text

    from app.db import get_engine

    s, _ = make_set(ada)
    live = ada.post(f"/api/sets/{s['id']}/live").json()
    with get_engine().begin() as conn:
        conn.execute(
            text("update live_sessions set last_change_at = now() - :d"),
            {"d": timedelta(hours=4, minutes=1)},
        )
    assert client.get(f"/api/public/screens/{live['projection_code']}").status_code == 404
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
    topic = f"screen-{live['projection_code']}"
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
            again = c2.get(f"/api/public/screens/{live['projection_code']}").json()
            assert again["live"]["seq"] == 1
            item = items[0]
            c2.put(
                f"/api/items/{item['id']}",
                headers=ada.headers,
                json={"title": "New", "content": item["content"], "version": 1},
            )
            assert ws.receive_json()["event"] == "content"


def test_a_live_session_has_a_sheet_link_and_a_projection_link(ada, client):
    s, _ = make_set(ada)
    assert ada.get(f"/api/sets/{s['id']}").json()["live"] is None
    live = ada.post(f"/api/sets/{s['id']}/live").json()
    sheet, projection = live["sheet_code"], live["projection_code"]
    assert len({sheet, projection, live["join_code"]}) == 3
    assert live["sheet_url"] == f"http://ow.test/sheet/{sheet}"
    assert live["projection_url"] == f"http://ow.test/projection/{projection}"
    listed = ada.get(f"/api/workspaces/{ada.personal}/sets").json()[0]["live"]
    assert listed["sheet_url"] == live["sheet_url"]
    assert listed["projection_url"] == live["projection_url"]
    assert "link" not in ada.get(f"/api/sets/{s['id']}").json()

    view = client.get(f"/api/public/sheet/{sheet}").json()
    assert len(view["set"]["entries"]) == 2 and view["live"]["seq"] == 0
    assert view["channel"]["topic"] == f"sheet-{sheet}"
    ada.put(f"/api/live/{live['id']}/state", json={"seq": 1, "state": {"slideId": "s1"}})
    assert client.get(f"/api/public/sheet/{sheet}").json()["live"]["state"]["slideId"] == "s1"
    assert client.get(f"/api/public/screens/{sheet}").status_code == 404
    assert client.get(f"/api/public/sheet/{projection}").status_code == 404

    again = ada.post(f"/api/sets/{s['id']}/live").json()
    assert (again["sheet_code"], again["projection_code"]) == (sheet, projection)

    ada.post(f"/api/live/{live['id']}/end")
    gone = client.get(f"/api/public/sheet/{sheet}")
    assert gone.status_code == 404 and gone.json()["detail"] == "This link has ended"
    screen = client.get(f"/api/public/screens/{projection}")
    assert screen.status_code == 404 and screen.json()["detail"] == "This Projection link has ended"

    fresh = ada.post(f"/api/sets/{s['id']}/live").json()
    assert fresh["sheet_code"] not in (sheet, projection)
    assert fresh["projection_code"] not in (sheet, projection)
    assert client.get(f"/api/public/sheet/{fresh['sheet_code']}").status_code == 200


def test_set_links_are_gone(ada, client):
    s, _ = make_set(ada)
    assert ada.put(f"/api/sets/{s['id']}/link").status_code in (404, 405)
    assert ada.delete(f"/api/sets/{s['id']}/link").status_code in (404, 405)
    assert client.get("/api/public/follow/anything").status_code == 404


def test_the_sheet_topic_gets_a_listen_grant_and_pushes(ada, app, client):
    from app.adapters import get_signin

    s, items = make_set(ada)
    live = ada.post(f"/api/sets/{s['id']}/live").json()
    topic = f"sheet-{live['sheet_code']}"
    bearer = {"Authorization": f"Bearer {get_signin().issue('viewer@example.test', '')}"}
    assert client.post("/api/live/listen", json={"topic": topic}, headers=bearer).status_code == 204
    follow = client.post("/api/live/listen", json={"topic": "follow-x"}, headers=bearer)
    assert follow.status_code == 404
    with TestClient(app) as c2:
        with c2.websocket_connect(f"/api/live-channel?topic={topic}") as ws:
            c2.put(
                f"/api/live/{live['id']}/state",
                headers=ada.headers,
                json={"seq": 1, "state": {"slideId": "s1"}},
            )
            assert ws.receive_json()["event"] == "state"
            item = items[0]
            c2.put(
                f"/api/items/{item['id']}",
                headers=ada.headers,
                json={"title": "New", "content": item["content"], "version": 1},
            )
            assert ws.receive_json()["event"] == "content"
            c2.post(f"/api/live/{live['id']}/end", headers=ada.headers)
            assert ws.receive_json()["event"] == "ended"
    ended = client.post("/api/live/listen", json={"topic": topic}, headers=bearer)
    assert ended.status_code == 404


def test_public_routes_only_read(app):
    paths = app.openapi()["paths"]
    public = {p: ops for p, ops in paths.items() if p.startswith("/api/public")}
    assert public and all(set(ops) == {"get"} for ops in public.values())


def test_set_delete_ends_live_and_restore(ada, client):
    s, _ = make_set(ada)
    live = ada.post(f"/api/sets/{s['id']}/live").json()
    ada.delete(f"/api/sets/{s['id']}")
    assert client.get(f"/api/public/screens/{live['projection_code']}").status_code == 404
    assert [x["id"] for x in ada.get(f"/api/workspaces/{ada.personal}/trash/sets").json()] == [
        s["id"]
    ]
    assert ada.post(f"/api/sets/{s['id']}/restore").json()["deleted_at"] is None


def test_screen_count(ada, app):
    s, _ = make_set(ada)
    live = ada.post(f"/api/sets/{s['id']}/live").json()
    assert live["screens"] == 0
    with TestClient(app) as c2:
        with c2.websocket_connect(f"/api/live-channel?topic=screen-{live['projection_code']}"):
            got = c2.get(f"/api/live/{live['id']}", headers=ada.headers).json()
            assert got["screens"] == 1


def test_viewers_get_a_listen_grant_only_for_open_links(ada, client):
    from sqlalchemy import text

    from app.adapters import get_signin
    from app.db import get_engine

    s, _ = make_set(ada)
    code = ada.post(f"/api/sets/{s['id']}/live").json()["projection_code"]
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


def test_projection_and_sheet_links_stop_when_their_group_is_deleted(ada, client):
    g = ada.post("/api/workspaces", json={"name": "Band"}).json()["id"]
    item = ada.post(f"/api/workspaces/{g}/items", json=song()).json()
    s = ada.post(
        f"/api/workspaces/{g}/sets", json={"title": "Sunday", "entries": [{"item_id": item["id"]}]}
    ).json()
    live = ada.post(f"/api/sets/{s['id']}/live").json()
    code, sheet = live["projection_code"], live["sheet_code"]
    assert client.get(f"/api/public/screens/{code}").status_code == 200
    assert client.get(f"/api/public/sheet/{sheet}").status_code == 200

    assert ada.delete(f"/api/workspaces/{g}").status_code == 204
    screen = client.get(f"/api/public/screens/{code}")
    follow = client.get(f"/api/public/sheet/{sheet}")
    assert screen.status_code == 404 and follow.status_code == 404
    assert "deleted" in screen.json()["detail"] and "deleted" in follow.json()["detail"]
    assert "Sunday" not in screen.text + follow.text


def _age_controls(seconds):
    from datetime import timedelta

    from sqlalchemy import text

    from app.db import get_engine
    from app.models_common import utcnow

    old = (utcnow() - timedelta(seconds=seconds)).isoformat()
    with get_engine().begin() as conn:
        conn.execute(
            text(
                "update live_sessions set controls = (select coalesce("
                "jsonb_object_agg(k, v || jsonb_build_object('seen', cast(:old as text))), "
                "'{}'::jsonb) from jsonb_each(controls) as e(k, v))"
            ),
            {"old": old},
        )


LAPTOP = {"device": "laptop-0001", "slot": "computer"}
DESK = {"device": "desktop-0002", "slot": "computer"}
PHONE = {"device": "phone-00001", "slot": "phone"}
PHONE2 = {"device": "phone-00002", "slot": "phone"}


def test_presenting_starts_the_session_and_holds_the_computer_slot(ada, client):
    s, _ = make_set(ada)
    live = ada.post(f"/api/sets/{s['id']}/live", json=LAPTOP).json()
    assert live["control"] == "yes" and live["held"] == ["computer"]
    assert live["join_url"] == f"http://ow.test/live/{live['join_code']}"
    assert live["join_code"] != live["projection_code"]
    again = ada.post(f"/api/sets/{s['id']}/live", json=LAPTOP).json()
    assert again["id"] == live["id"] and again["control"] == "yes"
    summary = ada.get(f"/api/sets/{s['id']}").json()["live"]
    assert summary["join_url"] == live["join_url"]


def test_one_computer_and_one_phone_control_together(ada):
    s, items = make_set(ada)
    live = ada.post(f"/api/sets/{s['id']}/live", json=LAPTOP).json()
    phone = ada.post(f"/api/sets/{s['id']}/live", json=PHONE).json()
    assert phone["control"] == "yes" and sorted(phone["held"]) == ["computer", "phone"]
    url = f"/api/live/{live['id']}/state"
    one = ada.put(url, json={"seq": 1, "device": LAPTOP["device"], "state": {"slideId": "s1"}})
    assert one.json()["seq"] == 1
    two = ada.put(url, json={"seq": 1, "device": PHONE["device"], "state": {"slideId": "s2"}})
    assert two.status_code == 200 and two.json()["seq"] == 2
    assert two.json()["state"]["slideId"] == "s2"
    three = ada.put(url, json={"seq": 2, "device": LAPTOP["device"], "state": {"slideId": "s1"}})
    assert three.json()["seq"] == 3 and three.json()["state"]["slideId"] == "s1"


def test_a_second_computer_is_asked_and_can_take_control(ada):
    s, _ = make_set(ada)
    live = ada.post(f"/api/sets/{s['id']}/live", json=LAPTOP).json()
    asked = ada.post(f"/api/sets/{s['id']}/live", json=DESK).json()
    assert asked["control"] == "ask" and asked["id"] == live["id"]
    beat = ada.post(f"/api/live/{live['id']}/beat", json={"device": LAPTOP["device"]}).json()
    assert beat["control"] == "yes"
    taken = ada.post(f"/api/live/{live['id']}/control", json={**DESK, "take": True}).json()
    assert taken["control"] == "yes"
    lost = ada.post(f"/api/live/{live['id']}/beat", json={"device": LAPTOP["device"]}).json()
    assert lost["control"] == "no" and lost["ended_at"] is None
    refused = ada.put(
        f"/api/live/{live['id']}/state",
        json={"seq": 9, "device": LAPTOP["device"], "state": {"slideId": "x"}},
    )
    assert refused.status_code == 409
    assert refused.json()["detail"]["message"] == "Another device took control"
    back = ada.post(f"/api/live/{live['id']}/control", json={**LAPTOP, "take": True}).json()
    assert back["control"] == "yes"


def test_a_second_phone_is_asked_and_a_silent_one_gives_way(ada):
    s, _ = make_set(ada)
    live = ada.post(f"/api/sets/{s['id']}/live", json=PHONE).json()
    assert ada.post(f"/api/sets/{s['id']}/live", json=PHONE2).json()["control"] == "ask"
    _age_controls(31)
    assert ada.post(f"/api/sets/{s['id']}/live", json=PHONE2).json()["control"] == "yes"
    gone = ada.post(f"/api/live/{live['id']}/beat", json={"device": PHONE["device"]}).json()
    assert gone["control"] == "no"


def test_a_beat_keeps_the_slot_fresh(ada):
    s, _ = make_set(ada)
    live = ada.post(f"/api/sets/{s['id']}/live", json=LAPTOP).json()
    _age_controls(40)
    ada.post(f"/api/live/{live['id']}/beat", json={"device": LAPTOP["device"]})
    assert ada.post(f"/api/sets/{s['id']}/live", json=DESK).json()["control"] == "ask"
    _age_controls(31)
    beat = ada.get(f"/api/live/{live['id']}").json()
    assert beat["held"] == []


def test_the_beat_tells_of_set_and_item_changes(ada):
    s, items = make_set(ada)
    live = ada.post(f"/api/sets/{s['id']}/live", json=LAPTOP).json()
    beat = lambda: ada.post(  # noqa: E731
        f"/api/live/{live['id']}/beat", json={"device": LAPTOP["device"]}
    ).json()
    first = beat()["content"]
    assert first and beat()["content"] == first
    item = items[0]
    ada.put(
        f"/api/items/{item['id']}",
        json={"title": "New", "content": item["content"], "version": 1},
    )
    second = beat()["content"]
    assert second != first
    entries = [{"item_id": items[1]["id"]}]
    ada.put(f"/api/sets/{s['id']}", json={"title": "Sunday", "entries": entries, "version": 1})
    assert beat()["content"] != second


def test_ending_tells_the_controlling_devices(ada):
    s, _ = make_set(ada)
    live = ada.post(f"/api/sets/{s['id']}/live", json=LAPTOP).json()
    ada.post(f"/api/sets/{s['id']}/live", json=PHONE)
    ada.post(f"/api/live/{live['id']}/end")
    beat = ada.post(f"/api/live/{live['id']}/beat", json={"device": LAPTOP["device"]}).json()
    assert beat["ended_at"] is not None and beat["control"] == "no"
    assert ada.post(f"/api/live/{live['id']}/control", json=LAPTOP).status_code == 410


def test_joining_by_the_qr_code(ada, ben, client):
    s, _ = make_set(ada)
    live = ada.post(f"/api/sets/{s['id']}/live", json=LAPTOP).json()
    code = live["join_code"]
    mine = ada.get(f"/api/live/join/{code}").json()
    assert mine == {
        "live_id": live["id"],
        "set_id": s["id"],
        "workspace_id": ada.personal,
        "may_control": True,
    }
    assert ben.get(f"/api/live/join/{code}").json()["may_control"] is False
    assert client.get(f"/api/live/join/{code}").status_code == 401
    assert ben.post(f"/api/sets/{s['id']}/live", json=PHONE).status_code == 404
    ada.post(f"/api/live/{live['id']}/end")
    assert ada.get(f"/api/live/join/{code}").status_code == 404


def test_a_group_member_who_scans_may_control(ada, ben):
    g = ada.post("/api/workspaces", json={"name": "Band"}).json()["id"]
    item = ada.post(f"/api/workspaces/{g}/items", json=song()).json()
    s = ada.post(
        f"/api/workspaces/{g}/sets", json={"title": "Sunday", "entries": [{"item_id": item["id"]}]}
    ).json()
    invite = ada.post(f"/api/workspaces/{g}/invitations", json={"role": "member"}).json()
    ben.post(f"/api/invitations/{invite['code']}/accept")
    live = ada.post(f"/api/sets/{s['id']}/live", json=LAPTOP).json()
    assert ben.get(f"/api/live/join/{live['join_code']}").json()["may_control"] is True
    assert ben.post(f"/api/sets/{s['id']}/live", json=PHONE).json()["control"] == "yes"


def test_the_qr_follower_view_reads_the_session(ada, client):
    s, _ = make_set(ada)
    live = ada.post(f"/api/sets/{s['id']}/live", json=LAPTOP).json()
    code = live["join_code"]
    ada.put(
        f"/api/live/{live['id']}/state",
        json={"seq": 1, "device": LAPTOP["device"], "state": {"slideId": "s1"}},
    )
    view = client.get(f"/api/public/live/{code}").json()
    assert len(view["set"]["entries"]) == 2 and view["live"]["state"]["slideId"] == "s1"
    assert view["channel"]["topic"] == f"join-{code}"
    assert client.get(f"/api/public/screens/{code}").status_code == 404
    ada.post(f"/api/live/{live['id']}/end")
    gone = client.get(f"/api/public/live/{code}")
    assert gone.status_code == 404 and gone.json()["detail"] == "This session has ended"


def test_the_qr_topic_gets_a_listen_grant_and_pushes(ada, app, client):
    from app.adapters import get_signin

    s, items = make_set(ada)
    live = ada.post(f"/api/sets/{s['id']}/live", json=LAPTOP).json()
    topic = f"join-{live['join_code']}"
    bearer = {"Authorization": f"Bearer {get_signin().issue('viewer@example.test', '')}"}
    assert client.post("/api/live/listen", json={"topic": topic}, headers=bearer).status_code == 204
    with TestClient(app) as c2:
        with c2.websocket_connect(f"/api/live-channel?topic={topic}") as ws:
            c2.put(
                f"/api/live/{live['id']}/state",
                headers=ada.headers,
                json={"seq": 1, "device": LAPTOP["device"], "state": {"slideId": "s2"}},
            )
            assert ws.receive_json()["payload"]["state"]["slideId"] == "s2"
            item = items[0]
            c2.put(
                f"/api/items/{item['id']}",
                headers=ada.headers,
                json={"title": "New", "content": item["content"], "version": 1},
            )
            assert ws.receive_json()["event"] == "content"
    ada.post(f"/api/live/{live['id']}/end")
    closed = client.post("/api/live/listen", json={"topic": topic}, headers=bearer)
    assert closed.status_code == 404


def test_the_six_hour_end_reaches_an_open_phone(ada):
    from datetime import timedelta

    from sqlalchemy import text

    from app.db import get_engine

    s, _ = make_set(ada)
    live = ada.post(f"/api/sets/{s['id']}/live", json=PHONE).json()
    with get_engine().begin() as conn:
        conn.execute(
            text("update live_sessions set last_change_at = now() - :d"),
            {"d": timedelta(hours=4, minutes=1)},
        )
    beat = ada.post(f"/api/live/{live['id']}/beat", json={"device": PHONE["device"]}).json()
    assert beat["ended_at"] is not None and beat["control"] == "no"


def test_a_report_without_a_device_is_refused_once_devices_hold_control(ada):
    s, _ = make_set(ada)
    old = ada.post(f"/api/sets/{s['id']}/live").json()
    kept = ada.put(f"/api/live/{old['id']}/state", json={"seq": 1, "state": {"slideId": "s1"}})
    assert kept.status_code == 200 and kept.json()["state"]["slideId"] == "s1"
    ada.post(f"/api/live/{old['id']}/end")
    live = ada.post(f"/api/sets/{s['id']}/live", json=LAPTOP).json()
    url = f"/api/live/{live['id']}/state"
    ada.put(url, json={"seq": 1, "device": LAPTOP["device"], "state": {"slideId": "s1"}})
    sneaky = ada.put(url, json={"seq": 99, "state": {"slideId": "x"}})
    assert sneaky.status_code == 409
    assert sneaky.json()["detail"]["message"] == "Another device took control"
    now = ada.get(f"/api/live/{live['id']}").json()
    assert now["seq"] == 1 and now["state"]["slideId"] == "s1"


def test_a_session_started_by_older_code_still_gets_its_codes(ada, client):
    import uuid

    from sqlalchemy import text

    from app.db import get_engine

    s, _ = make_set(ada)
    with get_engine().begin() as conn:
        row = conn.execute(
            text(
                "insert into live_sessions (id, set_id, workspace_id, screen_code, state, seq, "
                "started_at, last_change_at) values (:id, :set_id, :ws, :code, '{}'::jsonb, 0, "
                "now(), now()) returning join_code, sheet_code, controls"
            ),
            {"id": uuid.uuid4(), "set_id": s["id"], "ws": ada.personal, "code": uuid.uuid4().hex},
        ).one()
    assert len(row.join_code) == 64 and row.controls == {}
    assert len(row.sheet_code) == 64 and row.sheet_code != row.join_code
    assert client.get(f"/api/public/sheet/{row.sheet_code}").status_code == 200


def test_a_controlling_device_is_given_the_sessions_push_channel(ada):
    s, _ = make_set(ada)
    live = ada.post(f"/api/sets/{s['id']}/live", json=LAPTOP).json()
    assert live["channel"]["topic"] == f"join-{live['join_code']}"
    beat = ada.post(f"/api/live/{live['id']}/beat", json={"device": LAPTOP["device"]}).json()
    assert beat["channel"]["topic"] == live["channel"]["topic"]
    ada.post(f"/api/live/{live['id']}/end")
    ended = ada.get(f"/api/live/{live['id']}").json()
    assert ended["channel"] is None


def test_a_phone_that_releases_its_place_frees_it_at_once(ada):
    s, _ = make_set(ada)
    live = ada.post(f"/api/sets/{s['id']}/live", json=LAPTOP).json()
    ada.post(f"/api/sets/{s['id']}/live", json=PHONE)
    url = f"/api/live/{live['id']}/release"
    freed = ada.post(url, json={"device": PHONE["device"]})
    assert freed.status_code == 200 and freed.json()["held"] == ["computer"]
    assert freed.json()["ended_at"] is None
    assert ada.post(f"/api/sets/{s['id']}/live", json=PHONE2).json()["control"] == "yes"
    gone = ada.post(f"/api/live/{live['id']}/beat", json={"device": PHONE["device"]}).json()
    assert gone["control"] == "no"
    laptop = ada.post(f"/api/live/{live['id']}/beat", json={"device": LAPTOP["device"]}).json()
    assert laptop["control"] == "yes"


def test_releasing_changes_nothing_else(ada):
    s, _ = make_set(ada)
    live = ada.post(f"/api/sets/{s['id']}/live", json=LAPTOP).json()
    ada.post(f"/api/sets/{s['id']}/live", json=PHONE)
    ada.put(
        f"/api/live/{live['id']}/state",
        json={"seq": 1, "device": PHONE["device"], "state": {"slideId": "s1"}},
    )
    before = ada.get(f"/api/live/{live['id']}").json()
    ada.post(f"/api/live/{live['id']}/release", json={"device": PHONE["device"]})
    after = ada.get(f"/api/live/{live['id']}").json()
    for key in ("seq", "state", "operator_id", "last_change_at", "ended_at", "projection_code"):
        assert after[key] == before[key]
    assert after["held"] == ["computer"]


def test_releasing_a_place_not_held_or_twice_succeeds_quietly(ada):
    s, _ = make_set(ada)
    live = ada.post(f"/api/sets/{s['id']}/live", json=LAPTOP).json()
    url = f"/api/live/{live['id']}/release"
    nobody = ada.post(url, json={"device": PHONE["device"]})
    assert nobody.status_code == 200 and nobody.json()["held"] == ["computer"]
    ada.post(f"/api/sets/{s['id']}/live", json=PHONE)
    assert ada.post(url, json={"device": PHONE["device"]}).status_code == 200
    again = ada.post(url, json={"device": PHONE["device"]})
    assert again.status_code == 200 and again.json()["held"] == ["computer"]


def test_releasing_an_ended_session_answers_as_the_beat_does(ada):
    s, _ = make_set(ada)
    live = ada.post(f"/api/sets/{s['id']}/live", json=PHONE).json()
    ada.post(f"/api/live/{live['id']}/end")
    url = f"/api/live/{live['id']}/release"
    released = ada.post(url, json={"device": PHONE["device"]})
    beat = ada.post(f"/api/live/{live['id']}/beat", json={"device": PHONE["device"]})
    assert released.status_code == beat.status_code == 200
    assert released.json()["control"] == beat.json()["control"] == "no"
    assert released.json()["ended_at"] is not None


def test_only_a_member_may_release_a_place(ada, ben, client):
    s, _ = make_set(ada)
    live = ada.post(f"/api/sets/{s['id']}/live", json=PHONE).json()
    url = f"/api/live/{live['id']}/release"
    assert ben.post(url, json={"device": PHONE["device"]}).status_code == 404
    assert client.post(url, json={"device": PHONE["device"]}).status_code == 401
    assert ada.post(url, json={"device": "short"}).status_code == 422
    assert ada.get(f"/api/live/{live['id']}").json()["held"] == ["phone"]


def test_each_public_view_gives_the_sessions_other_codes(ada, client):
    s, _ = make_set(ada)
    live = ada.post(f"/api/sets/{s['id']}/live", json=LAPTOP).json()
    codes = {
        "projection": live["projection_code"],
        "sheet": live["sheet_code"],
        "join": live["join_code"],
    }
    assert client.get(f"/api/public/screens/{codes['projection']}").json()["codes"] == codes
    assert client.get(f"/api/public/sheet/{codes['sheet']}").json()["codes"] == codes
    assert client.get(f"/api/public/live/{codes['join']}").json()["codes"] == codes
