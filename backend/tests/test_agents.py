import base64
import json
import time
import uuid
from urllib.parse import parse_qs, urlsplit

import pytest
from conftest import song
from test_media_links import picture_item, upload
from test_scripture_parity import fixture_get

from app.features.agents import layout
from app.features.public import preview
from app.features.scripture import passages
from app.features.scripture import service as scripture_service
from app.features.usage import service as usage
from app.settings import get_settings

MODERN = "2026-07-28"


class Agent:
    def __init__(self, client, secret, version=MODERN):
        self.client = client
        self.secret = secret
        self.version = version
        self.n = 0

    def rpc(self, method, params=None, headers=None, version=None):
        self.n += 1
        version = version or self.version
        sent = {
            "Authorization": f"Bearer {self.secret}",
            "Accept": "application/json, text/event-stream",
            "MCP-Protocol-Version": version,
            "Mcp-Method": method,
        }
        if method == "tools/call":
            sent["Mcp-Name"] = params["name"]
        sent.update(headers or {})
        body = {"jsonrpc": "2.0", "id": self.n, "method": method, "params": params or {}}
        return self.client.post("/api/mcp", json=body, headers=sent)

    def call(self, name, **arguments):
        r = self.rpc("tools/call", {"name": name, "arguments": arguments})
        assert r.status_code == 200, r.text
        return r.json()["result"]

    def ok(self, name, **arguments):
        result = self.call(name, **arguments)
        assert result["isError"] is False, result["content"][0]["text"]
        return result["structuredContent"]

    def refused(self, name, **arguments):
        result = self.call(name, **arguments)
        assert result["isError"] is True, result["content"][0]["text"]
        return result["structuredContent"]["error"]


@pytest.fixture
def lines(monkeypatch):
    found = []
    monkeypatch.setattr(usage, "check", lambda call: None)
    monkeypatch.setattr(
        usage,
        "record",
        lambda call, outcome, ms, size=0, **kw: found.append(
            {"call": call, "outcome": outcome, "ms": ms, "size": size, **kw}
        ),
    )
    return found


@pytest.fixture(autouse=True)
def scripture(monkeypatch):
    monkeypatch.setattr(scripture_service, "live_get", fixture_get)
    monkeypatch.setattr(scripture_service, "youversion_ready", lambda: False)


def make_key(person, ws, name="Claude"):
    return person.post("/api/agent-keys", json={"workspace_id": ws, "name": name})


def agent_for(person, client, ws=None):
    r = make_key(person, ws or person.personal)
    assert r.status_code == 201, r.text
    return Agent(client, r.json()["secret"])


def group_with(owner, other, role="member"):
    g = owner.post("/api/workspaces", json={"name": "Band"}).json()
    code = owner.post(f"/api/workspaces/{g['id']}/invitations", json={}).json()["code"]
    other.post(f"/api/invitations/{code}/accept")
    if role != "member":
        owner.patch(f"/api/workspaces/{g['id']}/members/{other.id}", json={"role": role})
    return g["id"]


def test_anyone_may_make_a_key_for_their_personal_workspace(ada, client):
    r = make_key(ada, ada.personal)
    assert r.status_code == 201
    made = r.json()
    assert made["secret"].startswith("owk_") and made["workspace_kind"] == "personal"
    assert made["secret"][-4:] in made["hint"] and made["secret"] not in made["hint"]
    listed = ada.get("/api/agent-keys").json()
    assert [k["id"] for k in listed] == [made["id"]]
    assert "secret" not in listed[0] and listed[0]["last_used_at"] is None


def test_only_owner_and_admins_make_keys_in_a_group(ada, ben):
    g = group_with(ada, ben)
    assert make_key(ada, g).status_code == 201
    r = make_key(ben, g)
    assert r.status_code == 403 and "Owner and Admins" in r.json()["detail"]
    ada.patch(f"/api/workspaces/{g}/members/{ben.id}", json={"role": "admin"})
    assert make_key(ben, g).status_code == 201
    assert make_key(ben, ada.personal).status_code == 404


def test_the_sixth_live_key_is_refused(ada):
    made = [make_key(ada, ada.personal).json() for _ in range(5)]
    r = make_key(ada, ada.personal)
    assert r.status_code == 400 and "5 Agent keys" in r.json()["detail"]
    assert ada.delete(f"/api/agent-keys/{made[0]['id']}").status_code == 204
    assert make_key(ada, ada.personal).status_code == 201


def test_only_a_hash_is_stored(ada):
    from sqlalchemy import text

    from app.db import get_engine

    secret = make_key(ada, ada.personal).json()["secret"]
    with get_engine().connect() as conn:
        stored = conn.execute(text("select key_hash, hint from agent_keys")).one()
    assert secret not in stored.key_hash and secret not in stored.hint
    assert len(stored.key_hash) == 64


def test_a_switched_off_key_is_refused(ada, client, lines):
    made = make_key(ada, ada.personal).json()
    agent = Agent(client, made["secret"])
    assert agent.ok("view")["workspace"]["kind"] == "personal"
    ada.delete(f"/api/agent-keys/{made['id']}")
    r = agent.rpc("tools/call", {"name": "view", "arguments": {}})
    assert r.status_code == 401 and "switched off" in r.json()["error"]["message"]
    assert ada.get("/api/agent-keys").json() == []


def test_someone_elses_key_cannot_be_switched_off(ada, ben):
    made = make_key(ada, ada.personal).json()
    assert ben.delete(f"/api/agent-keys/{made['id']}").status_code == 404


def test_a_key_stops_when_its_person_loses_the_role(ada, ben, client, lines):
    g = group_with(ada, ben, "admin")
    agent = agent_for(ben, client, g)
    assert agent.ok("view")["workspace"]["id"] == g
    ada.patch(f"/api/workspaces/{g}/members/{ben.id}", json={"role": "member"})
    r = agent.rpc("tools/call", {"name": "view", "arguments": {}})
    assert r.status_code == 401 and "Owner or Admin" in r.json()["error"]["message"]
    ada.patch(f"/api/workspaces/{g}/members/{ben.id}", json={"role": "admin"})
    assert agent.ok("view")["workspace"]["id"] == g
    ada.delete(f"/api/workspaces/{g}/members/{ben.id}")
    r = agent.rpc("tools/call", {"name": "view", "arguments": {}})
    assert r.status_code == 401 and "no longer in its workspace" in r.json()["error"]["message"]


def test_a_bad_or_missing_key_is_refused(client):
    agent = Agent(client, "owk_not-a-key")
    assert agent.rpc("tools/list").status_code == 401
    r = client.post(
        "/api/mcp",
        json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
        headers={"MCP-Protocol-Version": MODERN, "Mcp-Method": "tools/list"},
    )
    assert r.status_code == 401 and "Authorization: Bearer" in r.json()["error"]["message"]


def test_a_key_cannot_reach_another_workspace(ada, ben, client, lines):
    theirs = ben.post(f"/api/workspaces/{ben.personal}/items", json=song()).json()
    other = ada.post("/api/workspaces", json={"name": "Choir"}).json()["id"]
    elsewhere = ada.post(f"/api/workspaces/{other}/items", json=song("Elsewhere")).json()
    elsewhere_set = ada.post(f"/api/workspaces/{other}/sets", json={"title": "x"}).json()
    agent = agent_for(ada, client)
    for target in (theirs["id"], elsewhere["id"], elsewhere_set["id"]):
        assert agent.refused("view", id=target)["kind"] == "not_found"
    assert (
        agent.refused("update_item", id=elsewhere["id"], version=1, title="Mine")["kind"]
        == "not_found"
    )
    assert agent.refused("delete_item", id=elsewhere["id"])["kind"] == "not_found"
    assert agent.refused("delete_set", id=elsewhere_set["id"])["kind"] == "not_found"
    error = agent.refused("create_set", title="Mixed", items=[{"item_id": elsewhere["id"]}])
    assert error["field"] == "items.0.item_id"
    listed = agent.ok("view")
    assert listed["items"] == [] and listed["sets"] == []
    assert ada.get(f"/api/items/{elsewhere['id']}").json()["title"] == "Elsewhere"


def test_guide_is_built_from_the_checked_shapes(ada, client, lines):
    from app.features.agents import guide
    from app.features.items import content

    agent = agent_for(ada, client)
    overview = agent.ok("guide")
    assert set(overview["kinds"]) == set(content.DEFINITIONS)
    song_guide = agent.ok("guide", topic="song")
    model, allowed = content.DEFINITIONS["song"]
    assert song_guide["content_shape"]["json_schema"] == model.model_json_schema()
    assert song_guide["content_shape"]["slide_kinds"] == sorted(allowed)
    content.check("song", guide.EXAMPLES["song"]["content"])
    agent.ok("guide", topic="set")
    assert agent.refused("guide", topic="nope")["field"] == "topic"


def test_the_guides_examples_are_accepted(ada, client, lines):
    from app.features.agents import guide

    agent = agent_for(ada, client)
    made = [agent.ok("create_item", **guide.EXAMPLES[k]) for k in ("song", "scripture", "message")]
    assert [m["kind"] for m in made] == ["song", "scripture", "message"]
    example = dict(guide.EXAMPLES["set"])
    example["items"] = [
        {**e, "item_id": m["id"]} for e, m in zip(example["items"], made, strict=True)
    ]
    assert agent.ok("create_set", **example)["items"] == [m["id"] for m in made]


def test_build_view_fix_and_delete_a_whole_set(ada, client, lines):
    agent = agent_for(ada, client)
    created = agent.ok("create_item", kind="song", title="Amazing Grace", content=song()["content"])
    assert created["version"] == 1 and created["slides"] == 1
    passage = agent.ok(
        "create_item",
        kind="scripture",
        scripture={"references": ["John 3:16-17"], "versions": ["ESV"]},
    )
    assert passage["title"] == "John 3:16-17 ESV" and passage["slides"] == 2
    message = agent.ok(
        "create_item",
        kind="message",
        title="Loved",
        scripture={"versions": ["KJV"]},
        content={
            "slides": [
                {"id": "a", "kind": "point", "pointType": "statement", "lines": ["Loved"]},
                {"passage": "John 3:16"},
            ]
        },
    )
    assert message["slides"] == 2
    made = agent.ok(
        "create_set",
        title="Sunday",
        items=[{"item_id": x["id"]} for x in (created, passage, message)],
    )
    shown = agent.ok("view", id=made["id"])
    order = [created["id"], passage["id"], message["id"]]
    assert [e["item_id"] for e in shown["entries"]] == order
    assert [i["id"] for i in shown["set"]["items"]] == order
    assert shown["preview_url"].startswith("http://ow.test/preview/s")
    assert "estimates" in shown["warnings_note"]
    assert shown["entries"][2]["slides"][1]["words"].startswith("John 3:16 KJV: For God")

    item = agent.ok("view", id=created["id"])
    assert item["slides"][0]["words"] == "Amazing grace how sweet the sound"
    content = item["item"]["content"]
    content["slides"][0]["lines"] = ["Amazing grace", "How sweet the sound"]
    saved = agent.ok("update_item", id=created["id"], version=1, content=content)
    assert saved["version"] == 2
    stale = agent.refused("update_item", id=created["id"], version=1, title="Again")
    assert stale["kind"] == "conflict" and "Someone else saved" in stale["message"]
    assert "version 2" in stale["message"]

    renamed = agent.ok("update_set", id=made["id"], version=1, title="Sunday morning")
    assert renamed["items"] == made["items"] and renamed["version"] == 2
    trimmed = agent.ok("update_set", id=made["id"], version=2, items=[{"item_id": passage["id"]}])
    assert trimmed["items"] == [passage["id"]]
    assert agent.refused("update_set", id=made["id"], version=2, title="x")["kind"] == "conflict"

    gone = agent.ok("delete_item", id=message["id"])
    assert gone["deleted"] is True and gone["was_in_sets"] == []
    trash = ada.get(f"/api/workspaces/{ada.personal}/trash/items").json()
    assert [t["id"] for t in trash] == [message["id"]]
    assert agent.ok("delete_set", id=made["id"])["deleted"] is True
    assert [s["id"] for s in ada.get(f"/api/workspaces/{ada.personal}/trash/sets").json()] == [
        made["id"]
    ]
    stored = ada.get(f"/api/items/{created['id']}").json()
    assert stored["updated_by"] == ada.id and stored["created_by"] == ada.id


def test_view_lists_and_searches(ada, client, lines):
    agent = agent_for(ada, client)
    ada.post(f"/api/workspaces/{ada.personal}/items", json=song())
    ada.post(f"/api/workspaces/{ada.personal}/items", json=song("How Great", ["Then sings"]))
    ada.post(f"/api/workspaces/{ada.personal}/sets", json={"title": "Easter"})
    listed = agent.ok("view")
    assert len(listed["items"]) == 2 and [s["title"] for s in listed["sets"]] == ["Easter"]
    found = agent.ok("view", search="great")
    assert [i["title"] for i in found["items"]] == ["How Great"] and found["sets"] == []


def test_a_wrong_shape_is_refused_naming_the_field(ada, client, lines):
    agent = agent_for(ada, client)
    bad = song()["content"]
    bad["slides"][0]["bogus"] = 1
    error = agent.refused("create_item", kind="song", title="x", content=bad)
    assert error["field"] == "content.slides.0.bogus" and "Invalid song content" in error["message"]
    wrong = {"slides": [{"id": "a", "kind": "point", "lines": ["x"]}]}
    assert agent.refused("create_item", kind="song", title="x", content=wrong)["field"] == (
        "content.slides"
    )
    assert agent.refused("create_item", kind="song", content=song()["content"])["field"] == "title"
    assert agent.refused("create_item", kind="hymn", title="x")["field"] == "kind"
    assert agent.refused("create_item", kind="song", title="x")["field"] == "content"
    assert agent.refused("view", id="not-an-id")["field"] == "id"
    assert agent.refused("create_item", kind="song", title="x", extra=1)["field"] == "extra"


def test_scripture_rules(ada, client, lines):
    agent = agent_for(ada, client)
    error = agent.refused(
        "create_item",
        kind="scripture",
        scripture={"references": ["John 3:16"], "versions": ["NIV"]},
    )
    assert error["kind"] == "unavailable" and "YouVersion" in error["message"]
    assert error["field"] == "scripture.versions.0"
    error = agent.refused(
        "create_item", kind="scripture", scripture={"references": ["Jn"], "versions": ["ESV"]}
    )
    assert error["field"] == "scripture.references.0" and "English book name" in error["message"]
    error = agent.refused(
        "create_item", kind="scripture", scripture={"references": ["John 3:16"], "versions": ["XX"]}
    )
    assert "Unknown version" in error["message"]
    error = agent.refused(
        "create_item",
        kind="scripture",
        scripture={"references": ["John 3:16"], "versions": ["ESV", "ESV"]},
    )
    assert error["field"] == "scripture.versions.1"
    error = agent.refused(
        "create_item",
        kind="scripture",
        scripture={"references": ["Obadiah 1:5"], "versions": ["ESV"]},
    )
    assert "That passage isn't in this version" in error["message"]
    two = agent.ok(
        "create_item",
        kind="scripture",
        title="Love",
        scripture={"references": ["John 3:16-17"], "versions": ["ESV", "CUNP"]},
        content={"template": {"fontScale": 0.9}},
    )
    shown = agent.ok("view", id=two["id"])["item"]
    assert shown["title"] == "Love" and shown["content"]["versions"] == ["ESV", "CUNP"]
    assert shown["content"]["template"] == {"fontScale": 0.9}
    again = agent.ok(
        "update_item",
        id=two["id"],
        version=1,
        scripture={"references": ["John 3:16"], "versions": ["KJV"]},
    )
    shown = agent.ok("view", id=again["id"])["item"]
    assert shown["title"] == "Love" and "versions" not in shown["content"]
    assert shown["content"]["slides"][0]["reference"] == "John 3:16 KJV"
    assert shown["content"]["template"] == {"fontScale": 0.9}


def test_youversion_versions_work_when_the_server_has_the_key(ada, client, lines, monkeypatch):
    monkeypatch.setattr(scripture_service, "youversion_ready", lambda: True)
    agent = agent_for(ada, client)
    made = agent.ok(
        "create_item",
        kind="scripture",
        scripture={"references": ["John 3:16"], "versions": ["NIV"]},
    )
    assert made["title"] == "John 3:16 NIV"


def test_media_can_be_viewed_and_put_in_a_set_but_not_made_or_changed(ada, client, lines):
    file = upload(ada, ada.personal)
    media = ada.post(f"/api/workspaces/{ada.personal}/items", json=picture_item(file["url"])).json()
    agent = agent_for(ada, client)
    shown = agent.ok("view", id=media["id"])
    assert shown["slides"][0]["words"] == "(a picture)"
    assert "/api/media/files/" in shown["item"]["content"]["slides"][0]["imageUrl"]
    assert agent.refused("create_item", kind="media", title="x", content={})["kind"] == "forbidden"
    assert agent.refused("update_item", id=media["id"], version=1, title="y")["kind"] == "forbidden"
    assert agent.refused("delete_item", id=media["id"])["kind"] == "forbidden"
    assert agent.ok("create_set", title="With pictures", items=[{"item_id": media["id"]}])


def test_an_agent_cannot_add_pictures_but_keeps_existing_ones(ada, client, lines):
    file = upload(ada, ada.personal)
    picture = {"id": "img", "kind": "image", "imageUrl": file["url"]}
    point = {"id": "p", "kind": "point", "pointType": "statement", "lines": ["Hello"]}
    agent = agent_for(ada, client)
    error = agent.refused(
        "create_item", kind="message", title="M", content={"slides": [point, picture]}
    )
    assert error["kind"] == "forbidden" and error["field"] == "content.slides.1.imageUrl"
    message = ada.post(
        f"/api/workspaces/{ada.personal}/items",
        json={"kind": "message", "title": "M", "content": {"slides": [point, picture]}},
    ).json()
    shown = agent.ok("view", id=message["id"])["item"]
    shown["content"]["slides"][0]["lines"] = ["Hello there"]
    assert agent.ok("update_item", id=message["id"], version=1, content=shown["content"])
    shown["content"]["slides"].append(
        {"id": "img2", "kind": "image", "imageUrl": "https://example.test/a.png"}
    )
    error = agent.refused("update_item", id=message["id"], version=2, content=shown["content"])
    assert error["field"] == "content.slides.2.imageUrl"
    youtube = {"id": "v", "kind": "video", "videoSource": "youtube", "youtubeId": "abcdefghijk"}
    assert agent.ok("create_item", kind="message", title="V", content={"slides": [youtube]})


def test_a_live_set_cannot_be_deleted_by_an_agent(ada, client, lines):
    s = ada.post(f"/api/workspaces/{ada.personal}/sets", json={"title": "Live"}).json()
    assert ada.post(f"/api/sets/{s['id']}/live").status_code in (200, 201)
    agent = agent_for(ada, client)
    assert agent.refused("delete_set", id=s["id"])["kind"] == "conflict"


def test_preview_links(ada, client, lines):
    created = ada.post(f"/api/workspaces/{ada.personal}/items", json=song()).json()
    agent = agent_for(ada, client)
    url = agent.ok("view", id=created["id"])["preview_url"]
    token = url.rsplit("/", 1)[1]
    shown = client.get(f"/api/public/preview/{token}")
    assert shown.status_code == 200 and shown.headers["cache-control"] == "no-store"
    body = shown.json()
    assert body["kind"] == "item" and body["set"]["items"][0]["title"] == "Amazing Grace"
    assert body["expires_at"] - time.time() == pytest.approx(3600, abs=30)

    assert "." not in token and len(token) == 67
    letter, hex_id, expires, sig = token[0], token[1:33], token[33:43], token[43:]
    altered = [
        f"{letter}{uuid.uuid4().hex}{expires}{sig}",
        f"{letter}{hex_id}{int(expires) + 3600}{sig}",
        f"s{hex_id}{expires}{sig}",
        f"{letter}{hex_id}{expires}{sig[:-2]}{'AA' if sig[-2:] != 'AA' else 'BB'}",
        "nonsense",
    ]
    for bad in altered:
        r = client.get(f"/api/public/preview/{bad}")
        assert r.status_code == 404 and "isn't valid" in r.json()["detail"], bad
    old = preview.sign("item", uuid.UUID(created["id"]), now=time.time() - 3601)
    r = client.get(f"/api/public/preview/{old}")
    assert r.status_code == 404 and "expired" in r.json()["detail"]
    ada.delete(f"/api/items/{created['id']}")
    assert client.get(f"/api/public/preview/{token}").status_code == 404


def test_preview_of_a_set_shows_its_pictures(ada, client, lines):
    file = upload(ada, ada.personal)
    media = ada.post(f"/api/workspaces/{ada.personal}/items", json=picture_item(file["url"])).json()
    s = ada.post(
        f"/api/workspaces/{ada.personal}/sets",
        json={"title": "Pics", "entries": [{"item_id": media["id"]}]},
    ).json()
    agent = agent_for(ada, client)
    token = agent.ok("view", id=s["id"])["preview_url"].rsplit("/", 1)[1]
    body = client.get(f"/api/public/preview/{token}").json()
    image = body["set"]["items"][0]["content"]["slides"][0]["imageUrl"]
    assert "?e=" in image and client.get(image).status_code == 200


def test_each_call_makes_exactly_one_usage_line(ada, client, lines):
    agent = agent_for(ada, client)
    agent.rpc("tools/list")
    assert lines == []
    agent.ok("view")
    agent.refused("create_item", kind="song", title="x", content={"slides": [{"bad": 1}]})
    agent.refused("view", id=str(uuid.uuid4()))
    agent.ok("guide", topic="song")
    agent.refused(
        "create_item", kind="scripture", scripture={"references": ["Nope 3"], "versions": ["ESV"]}
    )
    assert [(x["call"].name, x["outcome"]) for x in lines] == [
        ("view", "ok"),
        ("create_item", "error"),
        ("view", "error"),
        ("guide", "ok"),
        ("create_item", "error"),
    ]
    first = lines[0]
    assert first["call"].kind == "agent" and first["call"].user_id == uuid.UUID(ada.id)
    assert first["call"].workspace_id == uuid.UUID(ada.personal) and first["call"].key_id
    assert first["size"] > 0 and first["ms"] >= 0
    assert lines[1]["error_kind"] == "invalid" and lines[1]["error_field"] == "content.slides.0.id"
    assert lines[2]["error_kind"] == "not_found"
    assert lines[4]["error_message"] == "Couldn't read a reference"
    assert all("Nope 3" not in str(x.get("error_message")) for x in lines)


def test_a_refused_call_runs_nothing_and_says_when_to_retry(ada, client, monkeypatch):
    from fastapi import HTTPException

    recorded = []

    def refuse(call):
        raise HTTPException(
            429, {"message": "Too many calls: try again in 2 minutes", "retry_after": 120}
        )

    monkeypatch.setattr(usage, "check", refuse)
    monkeypatch.setattr(usage, "record", lambda *a, **k: recorded.append(a))
    agent = agent_for(ada, client)
    r = agent.rpc(
        "tools/call",
        {"name": "create_item", "arguments": {"kind": "song", "title": "x", **song()}},
    )
    assert r.status_code == 429 and r.headers["retry-after"] == "120"
    assert r.json()["error"]["data"]["retry_after"] == 120
    assert "try again in 2 minutes" in r.json()["error"]["message"]
    assert recorded == []
    assert ada.get(f"/api/workspaces/{ada.personal}/items").json() == []


def test_the_real_usage_limit_answers_429(ada, client, monkeypatch):
    from sqlalchemy import text

    from app.db import get_engine
    from app.settings import UsageLimits

    monkeypatch.setitem(
        get_settings().usage_limits, "agent", UsageLimits(minute=2, hour=100, day=100)
    )
    agent = agent_for(ada, client)
    assert agent.ok("view")["workspace"]["kind"] == "personal"
    assert agent.ok("guide")
    r = agent.rpc("tools/call", {"name": "view", "arguments": {}})
    assert r.status_code == 429
    retry = int(r.headers["retry-after"])
    assert 0 < retry <= 60 and r.json()["error"]["data"]["retry_after"] == retry
    assert "Please try again in 1 minute" in r.json()["error"]["message"]
    with get_engine().connect() as conn:
        rows = conn.execute(
            text("select name, outcome, key_id is not null as keyed from usage_lines order by at")
        ).all()
    assert [(n, o) for n, o, _ in rows] == [("view", "ok"), ("guide", "ok"), ("view", "refused")]
    assert all(k for _, _, k in rows)


def test_an_unexpected_failure_is_recorded_without_detail(ada, client, lines, monkeypatch):
    from app.features.agents import tools

    def boom(ctx, args):
        raise RuntimeError("secret detail")

    monkeypatch.setitem(tools.TOOLS, "view", tools.Tool("view", "View", "", tools.ViewArgs, boom))
    agent = agent_for(ada, client)
    error = agent.refused("view")
    assert error["kind"] == "internal" and "secret" not in error["message"]
    assert lines[0]["error_kind"] == "internal" and "secret" not in lines[0]["error_message"]


def test_last_used_is_kept(ada, client, lines):
    agent = agent_for(ada, client)
    agent.ok("view")
    assert ada.get("/api/agent-keys").json()[0]["last_used_at"] is not None


def test_protocol_modern_and_legacy(ada, client, lines):
    agent = agent_for(ada, client)
    found = agent.rpc("server/discover").json()["result"]
    assert MODERN in found["supportedVersions"] and found["resultType"] == "complete"
    assert found["_meta"]["io.modelcontextprotocol/serverInfo"]["name"] == "openworship"
    listed = agent.rpc("tools/list").json()["result"]["tools"]
    assert [t["name"] for t in listed] == [
        "guide",
        "view",
        "create_item",
        "update_item",
        "delete_item",
        "create_set",
        "update_set",
        "delete_set",
    ]
    assert all(t["inputSchema"]["type"] == "object" for t in listed)
    assert listed[1]["annotations"]["readOnlyHint"] is True

    legacy = Agent(client, agent.secret, version="2025-06-18")
    init = legacy.rpc("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}})
    result = init.json()["result"]
    assert result["protocolVersion"] == "2025-06-18" and "guide" in result["instructions"]
    assert "mcp-session-id" not in {k.lower() for k in init.headers}
    newer = legacy.rpc("initialize", {"protocolVersion": "2099-01-01"}).json()["result"]
    assert newer["protocolVersion"] == "2025-11-25"
    note = client.post(
        "/api/mcp",
        json={"jsonrpc": "2.0", "method": "notifications/initialized"},
        headers={"Authorization": f"Bearer {agent.secret}"},
    )
    assert note.status_code == 202 and note.content == b""
    tools_old = legacy.rpc("tools/list", headers={"Mcp-Method": "anything"})
    assert len(tools_old.json()["result"]["tools"]) == 8
    no_header = client.post(
        "/api/mcp",
        json={"jsonrpc": "2.0", "id": 9, "method": "tools/call", "params": {"name": "view"}},
        headers={"Authorization": f"Bearer {agent.secret}"},
    )
    assert no_header.json()["result"]["isError"] is False
    assert legacy.rpc("ping").json()["result"] == {}

    assert client.get("/api/mcp").status_code == 405
    assert client.delete("/api/mcp").status_code == 405
    r = agent.rpc("tools/list", version="1999-01-01")
    assert r.status_code == 400 and r.json()["error"]["code"] == -32022
    r = agent.rpc("tools/list", headers={"Mcp-Method": "tools/call"})
    assert r.status_code == 400 and r.json()["error"]["code"] == -32020
    r = agent.rpc("tools/call", {"name": "view"}, headers={"Mcp-Name": "guide"})
    assert r.status_code == 400 and r.json()["error"]["code"] == -32020
    encoded = "=?base64?" + base64.b64encode(b"view").decode() + "?="
    r = agent.rpc("tools/call", {"name": "view"}, headers={"Mcp-Name": encoded})
    assert r.json()["result"]["isError"] is False
    r = agent.rpc("tools/call", {"name": "go_live"}, headers={"Mcp-Name": "go_live"})
    assert r.json()["error"]["code"] == -32602
    r = agent.rpc("resources/list")
    assert r.status_code == 404 and r.json()["error"]["code"] == -32601
    r = client.post("/api/mcp", content=b"[]", headers={"Content-Type": "application/json"})
    assert r.status_code == 400
    r = client.post("/api/mcp", content=b"{", headers={"Content-Type": "application/json"})
    assert r.status_code == 400 and r.json()["error"]["code"] == -32700


def test_origin_is_checked(ada, client, lines):
    agent = agent_for(ada, client)
    r = agent.rpc("tools/list", headers={"Origin": "https://evil.example"})
    assert r.status_code == 403
    assert (
        agent.rpc("tools/list", headers={"Origin": get_settings().public_origin}).status_code == 200
    )
    assert agent.rpc("tools/list", headers={"Origin": "http://localhost:6274"}).status_code == 200


def test_warnings_are_estimates_from_the_layout(ada, client, lines):
    agent = agent_for(ada, client)
    short = {"id": "a", "kind": "lyric", "section": "V", "lines": ["One line"]}
    full = {"id": "b", "kind": "lyric", "section": "V", "lines": [f"Line {i}" for i in range(13)]}
    huge = {"id": "c", "kind": "lyric", "section": "V", "lines": [f"Line {i}" for i in range(40)]}
    long_line = {"id": "d", "kind": "lyric", "section": "V", "lines": ["word " * 30]}
    empty = {"id": "e", "kind": "lyric", "section": "V", "lines": []}
    crowded = {"id": "f", "kind": "lyric", "section": "V", "lines": [f"L{i}" for i in range(9)]}
    six = {"id": "g", "kind": "lyric", "section": "V", "lines": [f"L{i}" for i in range(6)]}
    made = agent.ok(
        "create_item",
        kind="song",
        title="Long",
        content={"slides": [short, full, huge, long_line, empty, crowded, six]},
    )
    assert [w["n"] for w in made["warnings"]] == [2, 3, 4, 5, 6]
    slides = agent.ok("view", id=made["id"])["slides"]
    assert slides[0]["warnings"] == []
    assert slides[1]["warnings"][0].startswith("13 lines on this slide, the text will")
    assert "cut off" in slides[2]["warnings"][0]
    assert "will wrap onto two lines" in slides[3]["warnings"][0]
    assert slides[4]["warnings"] == ["This slide has no text"]
    assert slides[5]["warnings"][0].startswith("9 lines on this slide: it fills the screen")
    assert slides[6]["warnings"] == []
    assert layout.lines_that_fit() == 11 and layout.chars_per_line() == 55


def test_font_size_changes_the_estimate(ada, client, lines):
    ada.patch(
        f"/api/workspaces/{ada.personal}/settings",
        json={"settings": {"songTemplate": {"fontScale": 1.5}}},
    )
    agent = agent_for(ada, client)
    lyric = {"id": "a", "kind": "lyric", "section": "V", "lines": [f"Line {i}" for i in range(9)]}
    made = agent.ok("create_item", kind="song", title="Big", content={"slides": [lyric]})
    assert made["warnings"]


def test_arrangements_use_the_items_section_keys(ada, client, lines):
    agent = agent_for(ada, client)
    made = agent.ok("create_item", kind="song", title="Grace", content=song()["content"])
    shown = agent.ok("view", id=made["id"])
    assert shown["section_keys"] == ["Verse 1#0"]
    error = agent.refused(
        "create_set", title="S", items=[{"item_id": made["id"], "arrangement": ["Verse 1"]}]
    )
    assert error["field"] == "items.0.arrangement.0" and "Verse 1#0" in error["message"]
    good = agent.ok(
        "create_set",
        title="S",
        items=[{"item_id": made["id"], "arrangement": ["Verse 1#0", "Verse 1#0"]}],
    )
    assert ada.get(f"/api/sets/{good['id']}").json()["entries"][0]["arrangement"] == [
        "Verse 1#0",
        "Verse 1#0",
    ]
    gone = agent.ok("delete_item", id=made["id"])
    assert gone["was_in_sets"] == [good["id"]]


def test_scripture_fetches_are_bounded(ada, client, lines):
    agent = agent_for(ada, client)
    error = agent.refused(
        "create_item",
        kind="scripture",
        scripture={"references": ["Genesis 1:1-9:1"], "versions": ["KJV"]},
    )
    assert error["field"] == "scripture.references.0" and "1 to 5 chapters" in error["message"]
    error = agent.refused(
        "create_item",
        kind="scripture",
        scripture={"references": ["Genesis 1:1-5:1"] * 5, "versions": ["KJV"]},
    )
    assert error["field"] == "scripture.references" and "at most 20" in error["message"]
    long = agent.refused(
        "create_item", kind="scripture", scripture={"references": ["x" * 101], "versions": ["KJV"]}
    )
    assert long["field"] == "scripture.references.0"


def test_a_long_message_passage_is_refused_quickly(ada, client, lines):
    agent = agent_for(ada, client)
    started = time.monotonic()
    error = agent.refused(
        "create_item",
        kind="message",
        title="M",
        scripture={"versions": ["ESV"]},
        content={"slides": [{"passage": "a" + " " * 16000 + "!"}]},
    )
    assert error["field"] == "content.slides.0.passage" and "100 characters" in error["message"]
    assert time.monotonic() - started < 0.5


def test_fetching_has_one_deadline_per_call():
    asked = []

    def slow(source, path, params, timeout):
        asked.append(timeout)
        time.sleep(0.3)
        return 200, b"[]"

    fetch = passages.Fetcher(slow, budget=1.6)
    fetch.json("bolls", "get-text/KJV/1/1/")
    fetch.json("bolls", "get-text/KJV/1/2/")
    try:
        fetch.json("bolls", "get-text/KJV/1/3/")
    except passages.PassageError as exc:
        assert "took too long" in str(exc)
    else:
        raise AssertionError("the third fetch should be refused")
    assert len(asked) == 2 and all(t <= passages.REQUEST_SECONDS for t in asked)
    assert asked[1] < asked[0]
    assert passages.BUDGET_SECONDS < 30


def test_a_video_address_counts_as_a_new_video_even_for_youtube(ada, client, lines):
    agent = agent_for(ada, client)
    slide = {
        "id": "v",
        "kind": "video",
        "videoSource": "youtube",
        "videoUrl": "https://any.example/x.mp4",
    }
    error = agent.refused("create_item", kind="message", title="V", content={"slides": [slide]})
    assert error["kind"] == "forbidden" and error["field"] == "content.slides.0.videoUrl"


def test_media_from_another_workspace_cannot_be_pulled_in_by_text(ada, ben, client, lines):
    g = group_with(ada, ben)
    file = upload(ada, g)
    path = urlsplit(file["url"]).path
    agent = agent_for(ada, client)
    lyric = {"id": "a", "kind": "lyric", "section": "V", "lines": [f"see {path}"]}
    error = agent.refused("create_item", kind="song", title="S", content={"slides": [lyric]})
    assert error["kind"] == "forbidden" and error["field"] == "content.slides.0.lines.0"
    usage = ada.get(f"/api/workspaces/{ada.personal}/media/usage").json()
    assert usage["used"] == 0


def test_media_already_in_the_item_survives_an_update(ada, client, lines):
    file = upload(ada, ada.personal)
    media_line = {"id": "a", "kind": "lyric", "section": "V", "lines": [file["url"]]}
    made = ada.post(
        f"/api/workspaces/{ada.personal}/items",
        json={"kind": "song", "title": "S", "content": {"slides": [media_line]}},
    ).json()
    agent = agent_for(ada, client)
    shown = agent.ok("view", id=made["id"])["item"]
    assert agent.ok("update_item", id=made["id"], version=1, content=shown["content"])


def test_the_usage_log_never_holds_names_the_agent_chose(ada, client, lines):
    agent = agent_for(ada, client)
    agent.refused("create_item", kind="song", title="x", secretname=1)
    lyric = {"id": "a", "kind": "lyric", "lines": ["x"], "linesByLang": {"privatekey": 5}}
    agent.refused("create_item", kind="song", title="x", content={"slides": [lyric]})
    extra = {"id": "a", "kind": "lyric", "lines": ["x"], "myfield": 1}
    agent.refused("create_item", kind="song", title="x", content={"slides": [extra]})
    logged = json.dumps([{k: v for k, v in x.items() if k != "call"} for x in lines])
    for name in ("secretname", "privatekey", "myfield"):
        assert name not in logged
    assert [x["error_field"] for x in lines] == [
        None,
        "content.slides.0.linesByLang",
        "content.slides.0",
    ]
    assert lines[1]["error_message"].startswith("Invalid song content: ")


def test_an_agent_cannot_change_what_a_live_screen_shows(ada, client, lines):
    item = ada.post(f"/api/workspaces/{ada.personal}/items", json=song()).json()
    s = ada.post(
        f"/api/workspaces/{ada.personal}/sets",
        json={"title": "Live", "entries": [{"item_id": item["id"]}]},
    ).json()
    agent = agent_for(ada, client)
    assert agent.ok("update_item", id=item["id"], version=1, title="Before")
    assert ada.post(f"/api/sets/{s['id']}/live").status_code in (200, 201)
    error = agent.refused("update_item", id=item["id"], version=2, title="During")
    assert error["kind"] == "conflict" and "being presented" in error["message"]
    assert agent.refused("delete_item", id=item["id"])["kind"] == "conflict"
    assert agent.refused("update_set", id=s["id"], version=1, title="x")["kind"] == "conflict"
    assert ada.get(f"/api/items/{item['id']}").json()["title"] == "Before"


def test_preview_pictures_expire_with_the_preview(ada, client, lines):
    file = upload(ada, ada.personal)
    media = ada.post(f"/api/workspaces/{ada.personal}/items", json=picture_item(file["url"])).json()
    s = ada.post(
        f"/api/workspaces/{ada.personal}/sets",
        json={"title": "Pics", "entries": [{"item_id": media["id"]}]},
    ).json()
    agent = agent_for(ada, client)
    for target in (media["id"], s["id"]):
        token = agent.ok("view", id=target)["preview_url"].rsplit("/", 1)[1]
        body = client.get(f"/api/public/preview/{token}").json()
        image = body["set"]["items"][0]["content"]["slides"][0]["imageUrl"]
        assert int(parse_qs(urlsplit(image).query)["e"][0]) == body["expires_at"]


def test_preview_of_a_deleted_workspace_is_refused(ada, ben, client, lines):
    g = group_with(ada, ben)
    item = ada.post(f"/api/workspaces/{g}/items", json=song()).json()
    s = ada.post(f"/api/workspaces/{g}/sets", json={"title": "G"}).json()
    agent = agent_for(ada, client, g)
    tokens = [
        agent.ok("view", id=t)["preview_url"].rsplit("/", 1)[1] for t in (item["id"], s["id"])
    ]
    assert all(client.get(f"/api/public/preview/{t}").status_code == 200 for t in tokens)
    assert ada.delete(f"/api/workspaces/{g}").status_code == 204
    assert all(client.get(f"/api/public/preview/{t}").status_code == 404 for t in tokens)


def test_youtube_ids_are_checked(ada):
    def video(youtube_id):
        slide = {"id": "v", "kind": "video", "videoSource": "youtube", "youtubeId": youtube_id}
        return {"kind": "message", "title": "V", "content": {"slides": [slide]}}

    ws = ada.personal
    assert ada.post(f"/api/workspaces/{ws}/items", json=video("dQw4w9WgXcQ")).status_code == 201
    bad = ada.post(f"/api/workspaces/{ws}/items", json=video('x");background:url(http://e/'))
    assert bad.status_code == 400 and "youtubeId" in bad.json()["detail"]


def test_bad_input_before_the_key_check_is_answered_not_crashed(ada, client, lines):
    agent = agent_for(ada, client)
    nested = b"[" * 100000 + b"]" * 100000
    r = client.post("/api/mcp", content=nested, headers={"Content-Type": "application/json"})
    assert r.status_code == 400 and r.json()["error"]["code"] == -32700
    r = agent.rpc("tools/list", headers={"Origin": "http://["})
    assert r.status_code == 403
    huge = b'{"jsonrpc": "2.0", "pad": "' + b"x" * (1024 * 1024) + b'"}'
    r = client.post("/api/mcp", content=huge, headers={"Content-Type": "application/json"})
    assert r.status_code == 413
    r = Agent(client, "x" * 5000).rpc("tools/list")
    assert r.status_code == 401
    r = Agent(client, agent.secret[:-1] + "!").rpc("tools/list")
    assert r.status_code == 401


def test_the_database_hides_parameters_in_errors():
    from app.db import get_engine

    assert get_engine().hide_parameters is True


def test_a_wrong_shape_is_named_before_the_picture_check(ada, client, lines):
    agent = agent_for(ada, client)
    image = {"id": "i", "kind": "image", "imageUrl": 123}
    error = agent.refused("create_item", kind="message", title="M", content={"slides": [image]})
    assert error["kind"] == "invalid" and error["field"] == "content.slides.0.imageUrl"
    error = agent.refused("create_item", kind="song", title="S", content={"slides": "nope"})
    assert error["kind"] == "invalid" and error["field"] == "content.slides"
