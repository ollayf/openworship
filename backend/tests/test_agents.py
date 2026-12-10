import base64
import json
import time
import uuid
from pathlib import Path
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

    def item(self, item_id):
        text = self.call("view", id=item_id)["content"][0]["text"]
        return json.loads(text.split("The item in full:\n", 1)[1])

    def words(self, item_id):
        return self.call("view", id=item_id)["content"][0]["text"]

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
    monkeypatch.setattr(scripture_service, "readable_youversion", lambda: None)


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
    assert r.status_code == 400 and "5 keys of your own" in r.json()["detail"]
    assert ada.delete(f"/api/agent-keys/{made[0]['id']}").status_code == 204
    assert make_key(ada, ada.personal).status_code == 201


def test_hidden_marks_are_taken_out_of_a_key_name(ada, ben, client, lines):
    from sqlalchemy import text

    from app.db import get_engine

    hebrew = "\u05e7\u05dc\u05d5\u05d3"
    arabic = "\u0643\u0644\u0648\u062f 2"
    persian = "\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645"
    family = "Bot \U0001f468\u200d\U0001f469\u200d\U0001f467"
    names = {
        "Claude\u202eedoC\u202c": "ClaudeedoC",
        "\u2067Bot\u2069 \u200b\u200e\u200f\u061c\ufeff1\u0007\n": "Bot 1",
        hebrew: hebrew,
        arabic: arabic,
        persian: persian,
        family: family,
    }
    g = group_with(ada, ben, "admin")
    for n, (given, kept) in enumerate(names.items()):
        r = make_key(ben, g if n < 3 else ben.personal, given)
        assert r.status_code == 201 and r.json()["name"] == kept, given
    shown = {k["name"] for k in ben.get("/api/agent-keys").json()}
    assert shown == set(names.values())
    shown = {k["name"] for k in ada.get(f"/api/workspaces/{g}/agent-keys").json()}
    assert shown == set(list(names.values())[:3])
    with get_engine().begin() as conn:
        conn.execute(text("update agent_keys set name = 'Old\u202eKey'"))
    assert {k["name"] for k in ben.get("/api/agent-keys").json()} == {"OldKey"}
    agent = Agent(client, make_key(ada, ada.personal, "A\u202eB").json()["secret"])
    made = agent.ok(
        "create_item",
        kind="song",
        title="S",
        content={"slides": [{"id": "a", "kind": "lyric", "lines": ["x"]}]},
    )
    agent.ok("update_item", id=made["id"], version=made["version"], title="T")
    with get_engine().begin() as conn:
        conn.execute(text("update agent_keys set name = 'A\u202eB'"))
    assert [c["key_name"] for c in ada.get("/api/agent-changes").json()] == ["AB", "AB"]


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
    told = agent.call("view")
    assert told["isError"] is True and told["structuredContent"]["error"]["kind"] == "switched_off"
    assert told["structuredContent"]["error"]["status"] == 401
    assert told["structuredContent"]["error"]["code"] == "key_switched_off"
    assert told["content"][0]["text"] == (
        "Refused (401, Agent key switched off). This Agent key has been switched off, so nothing "
        "was done. Your person can make a new key in Settings, Agent access, and set you up with "
        "it."
    )
    assert told["structuredContent"]["error"]["message"] == told["content"][0]["text"]
    for method in ("tools/list", "initialize", "server/discover"):
        r = agent.rpc(method, {"protocolVersion": "2025-06-18"})
        if method != "server/discover":
            assert r.status_code == 401 and "switched off" in r.json()["error"]["message"]
    unknown = Agent(client, "owk_" + "Z" * 43).rpc("tools/call", {"name": "view", "arguments": {}})
    assert unknown.status_code == 401
    assert ada.get("/api/agent-keys").json() == []


def test_someone_elses_key_cannot_be_switched_off(ada, ben):
    made = make_key(ada, ada.personal).json()
    assert ben.delete(f"/api/agent-keys/{made['id']}").status_code == 404


def test_a_key_stops_when_its_person_loses_the_role(ada, ben, client, lines):
    g = group_with(ada, ben, "admin")
    agent = agent_for(ben, client, g)
    assert agent.ok("view")["workspace"]["id"] == g
    ada.patch(f"/api/workspaces/{g}/members/{ben.id}", json={"role": "member"})
    assert "has been switched off" in agent.call("view")["content"][0]["text"]
    ada.patch(f"/api/workspaces/{g}/members/{ben.id}", json={"role": "admin"})
    assert "has been switched off" in agent.call("view")["content"][0]["text"]
    assert agent.rpc("tools/list").status_code == 401
    assert agent.rpc("initialize", {"protocolVersion": "2025-06-18"}).status_code == 401


def test_a_bad_or_missing_key_is_refused(client):
    agent = Agent(client, "owk_not-a-key")
    assert agent.rpc("tools/list").status_code == 401
    r = client.post(
        "/api/mcp",
        json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
        headers={"MCP-Protocol-Version": MODERN, "Mcp-Method": "tools/list"},
    )
    assert r.status_code == 401 and "Authorization: Bearer" in r.json()["error"]["message"]
    assert r.headers["WWW-Authenticate"] == 'Bearer realm="OpenWorship"'


def test_a_refused_key_is_answered_in_words_an_oauth_client_can_show(ada, client, lines):
    made = make_key(ada, ada.personal).json()
    ada.delete(f"/api/agent-keys/{made['id']}")
    sent = {"Authorization": f"Bearer {made['secret']}"}
    r = Agent(client, made["secret"], version="2025-06-18").rpc("initialize")
    assert r.status_code == 401
    assert r.headers["WWW-Authenticate"] == (
        'Bearer realm="OpenWorship", error="invalid_token", '
        'error_description="This Agent key isn\'t valid or has been switched off"'
    )
    for path in (
        "/.well-known/oauth-protected-resource",
        "/.well-known/oauth-protected-resource/api/mcp",
        "/.well-known/oauth-authorization-server",
        "/.well-known/oauth-authorization-server/api/mcp",
        "/.well-known/openid-configuration",
        "/.well-known/openid-configuration/api/mcp",
    ):
        r = client.get(path, headers={**sent, "Accept": "*/*"})
        assert r.status_code == 404 and r.headers["content-type"] == "application/json", path
        assert "no OAuth sign-in" in r.json()["error_description"], path
    registration = {"client_name": "MCP CLI Proxy", "redirect_uris": ["http://localhost/cb"]}
    r = client.post("/register", json=registration, headers=sent)
    assert r.status_code == 403 and r.json()["error_description"].startswith(
        "This Agent key isn't valid or has been switched off. OpenWorship has no OAuth sign-in"
    )
    r = client.post("/register", json=registration)
    assert r.status_code == 403
    assert r.json()["error_description"].startswith("Send your Agent key as 'Authorization: Bearer")
    live = make_key(ada, ada.personal).json()["secret"]
    r = client.post("/register", json=registration, headers={"Authorization": f"Bearer {live}"})
    assert r.status_code == 403 and r.json()["error_description"].startswith("OpenWorship has no")
    assert ada.get("/api/agent-keys").json()[0]["last_used_at"] is None


def test_a_key_cannot_reach_another_workspace(ada, ben, client, lines):
    theirs = ben.post(f"/api/workspaces/{ben.personal}/items", json=song()).json()
    other = ada.post("/api/workspaces", json={"name": "Choir"}).json()["id"]
    elsewhere = ada.post(f"/api/workspaces/{other}/items", json=song("Elsewhere")).json()
    elsewhere_set = ada.post(f"/api/workspaces/{other}/sets", json={"title": "x"}).json()
    agent = agent_for(ada, client)
    for target in (theirs["id"], elsewhere["id"], elsewhere_set["id"], str(uuid.uuid4())):
        error = agent.refused("view", id=target)
        assert error["kind"] == "not_found"
        assert error["message"] == "No item or set with this id in this workspace"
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
    full = model.model_json_schema()
    shown = song_guide["content_shape"]["json_schema"]
    assert set(shown["properties"]) == set(guide.CONTENT_FIELDS["song"])
    for name, field in shown["properties"].items():
        assert field == full["properties"][name], name
    slide = shown["$defs"]["Slide"]["properties"]
    assert set(slide) == set(guide.SLIDE_FIELDS["song"])
    assert all(slide[k] == full["$defs"]["Slide"]["properties"][k] for k in slide)
    assert song_guide["content_shape"]["slide_kinds"] == sorted(allowed)
    content.check("song", guide.EXAMPLES["song"]["content"])
    agent.ok("guide", topic="set")
    assert agent.refused("guide", topic="nope")["field"] == "topic"


def test_the_guides_examples_are_accepted(ada, client, lines):
    from app.features.agents import guide
    from app.features.items import content

    agent = agent_for(ada, client)
    assert set(guide.EXAMPLES) == {
        "song",
        "song_languages",
        "scripture",
        "message",
        "set",
        "set_link",
    }
    two = agent.ok("create_item", **guide.EXAMPLES["song_languages"])
    content.check("song", ada.get(f"/api/items/{two['id']}").json()["content"])
    made = [agent.ok("create_item", **guide.EXAMPLES[k]) for k in ("song", "scripture", "message")]
    assert [m["kind"] for m in made] == ["song", "scripture", "message"]
    example = dict(guide.EXAMPLES["set"])
    example["items"] = [
        {**e, "item_id": m["id"]} for e, m in zip(example["items"], made, strict=True)
    ]
    made_set = agent.ok("create_set", **example)
    assert made_set["items"] == [m["id"] for m in made]
    switch = {**guide.EXAMPLES["set_link"], "id": made_set["id"], "version": made_set["version"]}
    assert agent.ok("update_set", **switch)["set_link"]["on"] is True
    for kind, m in zip(("song", "scripture", "message"), made, strict=True):
        content.check(kind, ada.get(f"/api/items/{m['id']}").json()["content"])


def test_a_passage_entry_is_a_placeholder_the_server_replaces(ada, client, lines):
    from app.features.agents import guide
    from app.features.items import content

    agent = agent_for(ada, client)
    example = guide.EXAMPLES["message"]
    sent = example["content"]["slides"]
    assert sent[1] == {"passage": "John 4:13-14"}
    made = agent.ok("create_item", **example)
    stored = agent.item(made["id"])["content"]
    kinds = [s["kind"] for s in stored["slides"]]
    assert kinds[0] == "point" and kinds[-2:] == ["point", "point"]
    verses = stored["slides"][1:-2]
    assert verses and all(s["kind"] == "scripture" for s in verses)
    assert all(s["id"] and s["lines"] and s["reference"] == "John 4:13-14 ESV" for s in verses)
    assert all("passage" not in s for s in stored["slides"])
    assert len({s["id"] for s in stored["slides"]}) == len(stored["slides"])
    content.check("message", stored)

    told = agent.call("guide", topic="message")
    text, data = told["content"][0]["text"], told["structuredContent"]
    assert "The placeholder is not a Slide" in data["rules"] and "no id" in data["rules"]
    assert "the server replaces each placeholder" in data["rules"]
    assert 'after its {"passage"} placeholders are replaced' in text
    assert data["passage_entry"]["send"] == {"passage": "John 3:16-17"}
    assert "passage" not in json.dumps(data["content_shape"]["json_schema"])
    assert '{"passage": "John 3:16"} placeholder' in agent.ok("guide")["overview"]
    listed = agent.rpc("tools/list").json()["result"]["tools"]
    described = {t["name"]: t["inputSchema"]["properties"] for t in listed}
    assert "placeholder" in described["create_item"]["content"]["description"]

    stored["slides"].append({"passage": "John 3:16"})
    again = agent.ok(
        "update_item",
        id=made["id"],
        version=1,
        content=stored,
        scripture={"versions": ["ESV"]},
    )
    assert again["slides"] == len(kinds) + 1
    bad = {"slides": [{"passage": "John 3:16", "id": "p"}]}
    error = agent.refused(
        "create_item", kind="message", title="M", content=bad, scripture={"versions": ["ESV"]}
    )
    assert error["field"] == "content.slides.0.passage"
    error = agent.refused(
        "create_item", kind="song", title="S", content={"slides": [{"passage": "John 3:16"}]}
    )
    assert error["kind"] == "invalid"


def test_the_scripture_guide_lists_only_versions_that_work_here(ada, client, lines, monkeypatch):
    from app.features.agents import guide, tools
    from app.features.scripture import versions

    agent = agent_for(ada, client)
    without = agent.ok("guide", topic="scripture")
    assert without["youversion"] is False and guide.NO_YOUVERSION in without["rules"]
    assert without["versions"] == versions.without_youversion()
    assert "ESV" in without["versions"] and "NIV" not in without["versions"]
    assert all(versions.resolve(v).yv_id is None for v in without["versions"])
    assert (
        "ESV: English Standard Version" in without["rules"] and "\n  NIV:" not in without["rules"]
    )
    assert "<versions>" not in without["rules"]
    for version in without["versions"]:
        assert len(tools._keys(tools.ScriptureArgs(versions=[version]))) == 1
    for version in ("ESV", "KJV"):
        assert version in without["versions"]
        made = agent.ok(
            "create_item",
            kind="scripture",
            scripture={"references": ["John 3:16"], "versions": [version]},
        )
        assert made["title"] == f"John 3:16 {version}"
    error = agent.refused(
        "create_item", kind="scripture", scripture={"references": ["John 3:16"], "versions": ["X"]}
    )
    assert "NIV" not in error["message"] and "yv:" not in error["message"]
    error = agent.refused(
        "create_item",
        kind="scripture",
        scripture={"references": ["John 3:16"], "versions": ["NIV"]},
    )
    assert "isn't set up on this server" in error["message"]
    assert error["message"].endswith(
        "The app can't use NIV either for now, so there is nothing for your person to add "
        "there. Versions that load here: ESV, NKJV, NLT, KJV, NRSVCE. More are listed in guide "
        "topic scripture."
    )

    monkeypatch.setattr(scripture_service, "readable_youversion", lambda: frozenset({111, 12}))
    ready = agent.ok("guide", topic="scripture")
    assert ready["youversion"] is True
    assert ready["versions"] == versions.without_youversion() + ["yv:12", "yv:111"]
    assert "NIV: New International Version 2011 (YouVersion yv:111)" in ready["rules"]
    assert guide.NO_YOUVERSION not in ready["rules"]
    error = agent.refused(
        "create_item", kind="scripture", scripture={"references": ["John 3:16"], "versions": ["X"]}
    )
    assert "NIV, ASV, NLT" in error["message"]


def test_view_of_a_set_gives_each_items_section_keys(ada, client, lines):
    agent = agent_for(ada, client)
    slides = [
        {"id": "a", "kind": "lyric", "section": "Verse 1", "lines": ["One"]},
        {"id": "b", "kind": "lyric", "section": "Chorus", "lines": ["Two"]},
        {"id": "c", "kind": "lyric", "section": "Verse 1", "lines": ["Three"]},
    ]
    hymn = agent.ok("create_item", kind="song", title="Hymn", content={"slides": slides})
    other = agent.ok("create_item", kind="song", title="Other", content=song()["content"])
    made = agent.ok(
        "create_set", title="Sunday", items=[{"item_id": hymn["id"]}, {"item_id": other["id"]}]
    )
    result = agent.call("view", id=made["id"])
    entries = result["structuredContent"]["entries"]
    keys = ["Verse 1#0", "Chorus#0", "Verse 1#1"]
    assert entries[0]["section_keys"] == keys and entries[1]["section_keys"] == ["Verse 1#0"]
    assert entries[0]["section_keys"] == agent.ok("view", id=hymn["id"])["section_keys"]
    text = result["content"][0]["text"]
    assert f"section keys {', '.join(keys)}" in text and "section keys Verse 1#0\n" in text
    arranged = agent.ok(
        "update_set",
        id=made["id"],
        version=1,
        items=[{"item_id": hymn["id"], "arrangement": [keys[1], keys[0], keys[1]]}],
    )
    assert arranged["version"] == 2


def test_a_new_item_or_set_has_one_time_for_made_and_changed(ada, client, lines):
    agent = agent_for(ada, client)
    by_agent = agent.ok("create_item", kind="song", title="Grace", content=song()["content"])
    by_person = ada.post(f"/api/workspaces/{ada.personal}/items", json=song()).json()
    copied = ada.post(
        f"/api/items/{by_person['id']}/copy", json={"workspace_id": ada.personal}
    ).json()
    for item_id in (by_agent["id"], by_person["id"], copied["id"]):
        stored = ada.get(f"/api/items/{item_id}").json()
        assert stored["created_at"] == stored["updated_at"]
    made = agent.ok("create_set", title="Sunday", items=[{"item_id": by_agent["id"]}])
    shown = ada.get(f"/api/sets/{made['id']}").json()
    assert shown["created_at"] == shown["updated_at"]
    assert all(
        ada.get(f"/api/items/{e['item_id']}").json()["created_at"]
        == ada.get(f"/api/items/{e['item_id']}").json()["updated_at"]
        for e in shown["entries"]
    )
    posted = ada.post(
        f"/api/workspaces/{ada.personal}/sets", json={"title": "Monday", "entries": []}
    ).json()
    assert posted["created_at"] == posted["updated_at"]
    saved = ada.put(
        f"/api/sets/{posted['id']}", json={"title": "Tuesday", "entries": [], "version": 1}
    ).json()
    assert saved["updated_at"] > saved["created_at"]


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
    assert shown["set"]["items"] == 3 and shown["next_start"] is None
    assert shown["preview_url"].startswith("http://ow.test/preview/s")
    assert "estimates" in shown["warnings_note"]
    assert [e["slides"] for e in shown["entries"]] == [1, passage["slides"], 2]
    assert "] John 3:16 KJV: For God" in agent.words(message["id"])

    assert "] Amazing grace how sweet the sound\n" in agent.words(created["id"])
    content = agent.item(created["id"])["content"]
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
    shown = agent.item(two["id"])
    assert shown["title"] == "Love" and shown["content"]["versions"] == ["ESV", "CUNP"]
    assert shown["content"]["template"] == {"fontScale": 0.9}
    again = agent.ok(
        "update_item",
        id=two["id"],
        version=1,
        scripture={"references": ["John 3:16"], "versions": ["KJV"]},
    )
    shown = agent.item(again["id"])
    assert shown["title"] == "Love" and "versions" not in shown["content"]
    assert shown["content"]["slides"][0]["reference"] == "John 3:16 KJV"
    assert shown["content"]["template"] == {"fontScale": 0.9}


def test_youversion_versions_work_when_the_server_has_the_key(ada, client, lines, monkeypatch):
    monkeypatch.setattr(scripture_service, "readable_youversion", lambda: frozenset({111}))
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
    assert "] (a picture)\n" in agent.words(media["id"])
    assert "/api/media/files/" in agent.item(media["id"])["content"]["slides"][0]["imageUrl"]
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
    shown = agent.item(message["id"])
    shown["content"]["slides"][0]["lines"] = ["Hello there"]
    assert agent.ok("update_item", id=message["id"], version=1, content=shown["content"])
    shown["content"]["slides"].append(
        {"id": "img2", "kind": "image", "imageUrl": "https://example.test/a.png"}
    )
    error = agent.refused("update_item", id=message["id"], version=2, content=shown["content"])
    assert error["field"] == "content.slides.2.imageUrl"
    youtube = {"id": "v", "kind": "video", "videoSource": "youtube", "youtubeId": "abcdefghijk"}
    assert agent.ok("create_item", kind="message", title="V", content={"slides": [youtube]})


def test_a_deletion_says_only_the_person_can_restore_it(ada, client, lines):
    from app.features.agents import guide, tools

    told = (
        "Your person can restore it for 30 days in Settings, Recently deleted; you cannot "
        "restore it yourself."
    )
    item = ada.post(f"/api/workspaces/{ada.personal}/items", json=song()).json()
    s = ada.post(f"/api/workspaces/{ada.personal}/sets", json={"title": "S"}).json()
    agent = agent_for(ada, client)
    for tool, target in (("delete_item", item["id"]), ("delete_set", s["id"])):
        r = agent.rpc("tools/call", {"name": tool, "arguments": {"id": target}})
        assert told in r.json()["result"]["content"][0]["text"]
    assert tools.RESTORE == told
    assert "you cannot restore them yourself" in guide.overview()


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
    assert [(x["call"].name, x["outcome"], x["call"].among) for x in lines] == [
        ("tools/list", "ok", ("initialize", "tools/list"))
    ]
    lines.clear()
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
    told = agent.call("create_item", kind="song", title="x", content=song()["content"])
    assert told["isError"] is True
    assert told["structuredContent"]["error"]["kind"] == "limited"
    assert told["structuredContent"]["error"]["retry_after"] == 120
    assert told["structuredContent"]["error"]["status"] == 429
    assert told["structuredContent"]["error"]["code"] == "rate_limited"
    assert told["content"][0]["text"] == (
        "Too many calls (429, rate limited), so nothing was done. Wait 120 seconds, then try "
        "again: calling again sooner is refused too."
    )
    assert told["structuredContent"]["error"]["message"] == told["content"][0]["text"]
    r = agent.rpc("tools/list")
    assert r.status_code == 429 and r.headers["retry-after"] == "120"
    assert r.json()["error"]["data"]["retry_after"] == 120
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
    told = agent.call("view")
    retry = told["structuredContent"]["error"]["retry_after"]
    assert told["isError"] is True and 0 < retry <= 60
    assert f"Wait {retry} seconds, then try again" in told["content"][0]["text"]
    with get_engine().connect() as conn:
        rows = conn.execute(
            text("select name, outcome, key_id is not null as keyed from usage_lines order by at")
        ).all()
    assert [(n, o) for n, o, _ in rows] == [("view", "ok"), ("guide", "ok"), ("view", "refused")]
    assert all(k for _, _, k in rows)


def test_starting_up_is_counted_but_not_locked_out_by_tool_calls(ada, client, monkeypatch):
    from sqlalchemy import text

    from app.db import get_engine
    from app.settings import UsageLimits

    def rows():
        with get_engine().connect() as conn:
            found = conn.execute(text("select name, outcome from usage_lines order by id")).all()
        return [tuple(r) for r in found]

    monkeypatch.setitem(
        get_settings().usage_limits, "agent", UsageLimits(minute=1, hour=100, day=100)
    )
    agent = agent_for(ada, client)
    legacy = Agent(client, agent.secret, version="2025-06-18")
    assert agent.ok("view")["workspace"]["kind"] == "personal"
    assert agent.call("view")["structuredContent"]["error"]["kind"] == "limited"
    assert agent.rpc("tools/list").status_code == 200
    assert rows() == [("view", "ok"), ("view", "refused"), ("tools/list", "ok")]

    r = agent.rpc("tools/list")
    assert r.status_code == 429 and r.json()["error"]["code"] == -32029
    retry = int(r.headers["retry-after"])
    assert 0 < retry <= 60 and r.json()["error"]["data"]["retry_after"] == retry
    r = legacy.rpc("initialize", {"protocolVersion": "2025-06-18"})
    assert r.status_code == 429
    assert r.json()["error"]["message"].endswith(f"try again in {usage.wait_words(retry)}")
    assert rows()[3:] == [("tools/list", "refused"), ("initialize", "refused")]
    assert agent.rpc("ping").status_code == 200
    assert agent.rpc("server/discover").status_code == 200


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
    assert r.status_code == 403 and "id" not in r.json()
    assert r.json()["error"] == {
        "code": -32600,
        "message": "This origin may not call the agent endpoint",
    }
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
    assert slides[5]["warnings"][0].startswith("9 lines on this slide: so many lines fill")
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
    shown = agent.item(made["id"])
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
    assert error["kind"] == "conflict" and "can be changed once" in error["message"]
    error = agent.refused("delete_item", id=item["id"])
    assert error["kind"] == "conflict" and "can be deleted once" in error["message"]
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
    assert r.status_code == 413 and r.json()["jsonrpc"] == "2.0"
    assert r.json()["error"] == {
        "code": -32600,
        "message": "The request is over 1 MB. Send less in one call.",
    }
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


def test_a_huge_list_of_passages_is_refused_quickly(ada, client, lines):
    agent = agent_for(ada, client)
    for slides in (
        [0] * 150_000 + [{"passage": 0}] * 30_000,
        [{"passage": 0}] * 5_001,
        [{"passage": "John 3:16"}] * 5_001,
    ):
        started = time.monotonic()
        error = agent.refused(
            "create_item",
            kind="message",
            title="M",
            content={"slides": slides},
            scripture={"versions": ["ESV"]},
        )
        assert time.monotonic() - started < 3
        assert error["field"] == "content.slides" and "at most 5000 slides" in error["message"]
    started = time.monotonic()
    error = agent.refused(
        "create_item",
        kind="message",
        title="M",
        content={"slides": [{"passage": "John 3:16"}] * 5_000},
        scripture={"versions": ["ESV"]},
    )
    assert time.monotonic() - started < 3
    assert error["field"] == "content.slides.20.passage" and "20 chapters" in error["message"]
    assert ada.get(f"/api/workspaces/{ada.personal}/items").json() == []


def test_a_message_is_checked_before_its_passages_are_fetched(ada, client, lines, monkeypatch):
    from app.features.scripture import builder

    fetched = []
    real = builder.message_passage
    monkeypatch.setattr(
        builder, "message_passage", lambda *a, **k: fetched.append(a[2]) or real(*a, **k)
    )
    agent = agent_for(ada, client)
    point = {"id": "p", "kind": "point", "pointType": "statement", "lines": ["Hello"]}
    for wrong, field in (
        ({**point, "importIndex": "one"}, "content.slides.1.importIndex"),
        ({**point, "importIndex": [1]}, "content.slides.1.importIndex"),
        ({**point, "nope": 1}, "content.slides.1.nope"),
        (7, "content.slides.1"),
    ):
        error = agent.refused(
            "create_item",
            kind="message",
            title="M",
            content={"slides": [{"passage": "John 3:16"}, wrong]},
            scripture={"versions": ["ESV"]},
        )
        assert error["kind"] == "invalid" and error["field"] == field
    assert fetched == []
    made = agent.ok(
        "create_item",
        kind="message",
        title="M",
        content={"slides": [{"passage": "John 3:16"}, {**point, "importIndex": 4}]},
        scripture={"versions": ["ESV"]},
    )
    stored = agent.item(made["id"])["content"]["slides"]
    assert [s.get("importIndex") for s in stored] == [5, 4] and fetched == ["John 3:16"]


def test_numbers_that_are_not_json_are_refused_at_the_door(ada, client, lines):
    agent = agent_for(ada, client)
    sent = {
        "Authorization": f"Bearer {agent.secret}",
        "Content-Type": "application/json",
        "MCP-Protocol-Version": "2025-06-18",
    }
    for number in ("NaN", "Infinity", "-Infinity", "1e999"):
        body = (
            '{"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": '
            '"create_item", "arguments": {"kind": "song", "title": "S", "content": {"slides": '
            '[{"id": "a", "kind": "lyric", "lines": ["x"]}], "template": {"fontScale": '
            + number
            + "}}}}}"
        )
        r = client.post("/api/mcp", content=body.encode(), headers=sent)
        assert r.status_code == 400 and r.json()["error"]["code"] == -32700, number
    assert lines == [] and ada.get(f"/api/workspaces/{ada.personal}/items").json() == []


def test_a_request_id_must_be_a_string_or_a_number(ada, client, lines):
    deep = "[" * 400 + "]" * 400
    for bad in (deep, "[1]", '{"a": 1}', "true"):
        body = '{"jsonrpc": "2.0", "id": ' + bad + ', "method": "ping"}'
        r = client.post(
            "/api/mcp", content=body.encode(), headers={"Content-Type": "application/json"}
        )
        assert r.status_code == 400, bad[:20]
        assert r.json()["error"]["code"] == -32600 and "id" not in r.json()
    for good in ('"abc"', "7", "1.5"):
        body = '{"jsonrpc": "2.0", "id": ' + good + ', "method": "ping"}'
        r = client.post(
            "/api/mcp", content=body.encode(), headers={"Content-Type": "application/json"}
        )
        assert r.status_code == 200, good
    agent = agent_for(ada, client)
    for version, method in (
        ("2025-06-18", "initialize"),
        ("2025-06-18", "tools/list"),
        (MODERN, "tools/list"),
        (MODERN, "server/discover"),
    ):
        r = client.post(
            "/api/mcp",
            json={"jsonrpc": "2.0", "id": None, "method": method, "params": {}},
            headers={
                "Authorization": f"Bearer {agent.secret}",
                "MCP-Protocol-Version": version,
                "Mcp-Method": method,
            },
        )
        assert r.status_code == 400 and "id" not in r.json(), (version, method)
        assert r.json()["error"]["code"] == -32600, (version, method)
    note = client.post(
        "/api/mcp",
        json={"jsonrpc": "2.0", "method": "notifications/initialized"},
        headers={"Authorization": f"Bearer {agent.secret}"},
    )
    assert note.status_code == 202
    body = '{"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": ' + deep + "}}"
    r = client.post(
        "/api/mcp",
        content=body.encode(),
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {agent.secret}"},
    )
    assert r.status_code == 200 and r.json()["error"]["message"] == "Unknown tool: (not a name)"


def test_media_links_from_view_last_an_hour(ada, client, lines):
    file = upload(ada, ada.personal)
    media = ada.post(f"/api/workspaces/{ada.personal}/items", json=picture_item(file["url"])).json()
    made = ada.post(
        f"/api/workspaces/{ada.personal}/sets",
        json={"title": "Pics", "entries": [{"item_id": media["id"]}]},
    ).json()
    app_link = ada.get(f"/api/items/{media['id']}").json()["content"]["slides"][0]["imageUrl"]
    agent = agent_for(ada, client)
    now = int(time.time())
    one = agent.item(media["id"])["content"]["slides"][0]["imageUrl"]
    assert "imageUrl" not in json.dumps(agent.call("view", id=made["id"]))
    for link in (one,):
        expires = int(parse_qs(urlsplit(link).query)["e"][0])
        assert now + 3590 <= expires <= now + 3610
        assert client.get(link).status_code == 200
    assert int(parse_qs(urlsplit(app_link).query)["e"][0]) > now + 6 * 3600


def test_listing_reads_only_what_it_shows(ada, client, lines, monkeypatch):
    from sqlalchemy import event

    from app.db import get_engine
    from app.features.agents import tools

    ws = ada.personal
    made = [ada.post(f"/api/workspaces/{ws}/items", json=song(f"Song {n}")).json() for n in "abc"]
    ada.delete(f"/api/items/{made[2]['id']}")
    gone = ada.post(f"/api/workspaces/{ws}/items", json=song("Deleted")).json()
    entries = [{"item_id": made[0]["id"]}, {"item_id": gone["id"]}]
    sets = [
        ada.post(f"/api/workspaces/{ws}/sets", json={"title": t, "entries": entries}).json()
        for t in ("Sunday 100%", "Monday", "Tuesday")
    ]
    ada.delete(f"/api/items/{gone['id']}")
    ada.post(f"/api/sets/{sets[1]['id']}/live")
    agent = agent_for(ada, client)

    everything = agent.call("view")
    data = everything["structuredContent"]
    assert [i["title"] for i in data["items"]] == ["Song b", "Song a"]
    assert data["items"][0] == {
        "id": made[1]["id"],
        "kind": "song",
        "title": "Song b",
        "version": 1,
        "slides": 1,
    }
    assert [(s["title"], s["items"]) for s in data["sets"]] == [
        ("Tuesday", 1),
        ("Monday", 1),
        ("Sunday 100%", 1),
    ]
    said = everything["content"][0]["text"]
    assert "Sets (3):" in said and "Items (2):" in said
    assert f"- Monday · id {sets[1]['id']} · version 1 · 1 items · live now" in said
    assert said.count("live now") == 1 and "search to narrow" not in said
    found = agent.ok("view", search="100%")
    assert [s["title"] for s in found["sets"]] == ["Sunday 100%"] and found["items"] == []
    assert [i["title"] for i in agent.ok("view", search="song a")["items"]] == ["Song a"]

    monkeypatch.setattr(tools, "LIST_LIMIT", 1)
    ran = []

    def note(conn, cursor, statement, parameters, context, executemany):
        ran.append(statement)

    event.listen(get_engine(), "before_cursor_execute", note)
    try:
        cut = agent.call("view")
    finally:
        event.remove(get_engine(), "before_cursor_execute", note)
    assert len(cut["structuredContent"]["items"]) == 1
    assert len(cut["structuredContent"]["sets"]) == 1
    said = cut["content"][0]["text"]
    assert "Sets (3):" in said and "Items (2):" in said
    assert "Listed 1 of 3 sets and 1 of 2 items: search to narrow it." in said
    assert not any("items.search_plain" in s and "SELECT" in s.split("WHERE")[0] for s in ran)
    assert not any(s.lstrip().startswith("SELECT set_links") for s in ran)
    assert sum("set_links" in s for s in ran) == 1
    assert not any("FROM set_entries WHERE" in s for s in ran)
    listing = [s for s in ran if "FROM items" in s or "FROM sets" in s]
    assert sum("LIMIT" in s for s in listing) == 2


def test_a_list_of_references_is_every_passage_in_order(ada, client, lines):
    agent = agent_for(ada, client)
    made = agent.ok(
        "create_item",
        kind="scripture",
        scripture={"references": ["John 4:1, John 3:16,18"], "versions": ["ESV"]},
    )
    shown = agent.item(made["id"])["content"]["slides"]
    assert [s["reference"] for s in shown] == ["John 4:1 ESV", "John 3:16 ESV", "John 3:18 ESV"]
    assert made["title"] == "John 4:1; 3:16, 18 ESV"
    message = agent.ok(
        "create_item",
        kind="message",
        title="M",
        content={"slides": [{"passage": "John 3:16, 17"}]},
        scripture={"versions": ["ESV"]},
    )
    slides = agent.item(message["id"])["content"]["slides"]
    assert [(s["reference"], s["importIndex"]) for s in slides] == [
        ("John 3:16 ESV", 0),
        ("John 3:17 ESV", 1),
    ]


def test_a_title_of_only_spaces_is_refused(ada, client, lines):
    agent = agent_for(ada, client)
    refused = agent.refused("create_set", title="   ")
    assert refused["field"] == "title" and refused["message"] == "Give the set a title"
    assert ada.get(f"/api/workspaces/{ada.personal}/sets").json() == []
    made = agent.ok("create_set", title="Sunday")
    refused = agent.refused("update_set", id=made["id"], version=made["version"], title=" \t ")
    assert refused["field"] == "title"
    assert agent.ok("view", id=made["id"])["set"]["title"] == "Sunday"
    slides = {"slides": [{"id": "a", "kind": "lyric", "lines": ["x"]}]}
    assert agent.refused("create_item", kind="song", title="  ", content=slides)["field"] == "title"
    item = agent.ok("create_item", kind="song", title="Song", content=slides)
    refused = agent.refused("update_item", id=item["id"], version=item["version"], title="  ")
    assert refused["field"] == "title"


def test_an_agent_cannot_make_an_item_with_no_slides(ada, client, lines):
    agent = agent_for(ada, client)
    for kind in ("song", "message"):
        refused = agent.refused("create_item", kind=kind, title="Empty", content={"slides": []})
        assert refused["message"] == "An item needs at least one slide", kind
        assert refused["field"] == "content.slides"
        refused = agent.refused("create_item", kind=kind, title="Empty", content={})
        assert refused["message"] == "An item needs at least one slide", kind
    assert ada.get(f"/api/workspaces/{ada.personal}/items").json() == []
    slides = {"slides": [{"id": "a", "kind": "lyric", "lines": ["x"]}]}
    item = agent.ok("create_item", kind="song", title="Song", content=slides)
    refused = agent.refused(
        "update_item", id=item["id"], version=item["version"], content={"slides": []}
    )
    assert refused["field"] == "content.slides"
    made = ada.post(
        f"/api/workspaces/{ada.personal}/items", json={"kind": "song", "title": "", "content": {}}
    )
    assert made.status_code == 201
    renamed = agent.ok("update_item", id=made.json()["id"], version=1, title="Named")
    assert renamed["slides"] == 0


def test_two_versions_say_when_verses_per_slide_is_lowered(ada, client, lines):
    agent = agent_for(ada, client)
    two = {"references": ["John 3:16-18"], "versions": ["ESV", "KJV"], "verses_per_slide": 3}
    result = agent.call("create_item", kind="scripture", scripture=two)
    made = result["structuredContent"]
    assert made["notes"] == [
        "verses_per_slide 3 was made 2: with two versions a slide holds at most 2 verses."
    ]
    assert "Note: verses_per_slide 3 was made 2" in result["content"][0]["text"]
    assert made["slides"] == 2
    one = agent.ok(
        "create_item",
        kind="scripture",
        scripture={"references": ["John 3:16-18"], "versions": ["ESV"], "verses_per_slide": 3},
    )
    assert "notes" not in one and one["slides"] == 1
    fine = agent.ok("create_item", kind="scripture", scripture={**two, "verses_per_slide": 2})
    assert "notes" not in fine
    message = agent.ok(
        "create_item",
        kind="message",
        title="M",
        content={"slides": [{"passage": "John 3:16-18"}]},
        scripture={"versions": ["ESV", "KJV"], "verses_per_slide": 5},
    )
    assert message["notes"] == [
        "verses_per_slide 5 was made 2: with two versions a slide holds at most 2 verses."
    ]
    updated = agent.ok("update_item", id=made["id"], version=made["version"], scripture=two)
    assert len(updated["notes"]) == 1


def test_each_tool_says_truly_what_it_touches(ada, client, lines):
    listed = {
        t["name"]: t["annotations"]
        for t in agent_for(ada, client).rpc("tools/list").json()["result"]["tools"]
    }
    hints = {
        name: (a["readOnlyHint"], a["destructiveHint"], a["idempotentHint"], a["openWorldHint"])
        for name, a in listed.items()
    }
    assert hints == {
        "guide": (True, False, True, False),
        "view": (True, False, True, False),
        "create_item": (False, False, False, True),
        "update_item": (False, True, False, True),
        "delete_item": (False, True, True, False),
        "create_set": (False, False, False, False),
        "update_set": (False, True, False, False),
        "delete_set": (False, True, True, False),
    }


CONSTRAINTS = ("minLength", "maxLength", "minItems", "maxItems", "minimum", "maximum", "pattern")


def _resolved(node, defs):
    if "$ref" in node:
        return _resolved(defs[node["$ref"].rsplit("/", 1)[-1]], defs)
    kept = [n for n in node.get("anyOf", []) if n.get("type") != "null"]
    return _resolved(kept[0], defs) if len(kept) == 1 else node


def _unstated(model_node, stated, defs, path, misses):
    model_node = _resolved(model_node, defs)
    for word in CONSTRAINTS:
        if word not in model_node:
            continue
        want, have = model_node[word], stated.get(word)
        if have is None:
            misses.append(f"{path}: {word} {want} is not stated")
        elif word.startswith("min") and have < want or word.startswith("max") and have > want:
            misses.append(f"{path}: {word} is {have}, the tool enforces {want}")
        elif word == "pattern" and have != want:
            misses.append(f"{path}: pattern is {have}, the tool enforces {want}")
    if "enum" in model_node and not set(stated.get("enum", [])) <= set(model_node["enum"]):
        misses.append(f"{path}: enum states values the tool refuses")
    if model_node.get("additionalProperties") is False and stated.get("additionalProperties"):
        misses.append(f"{path}: the tool refuses unknown fields")
    for name in model_node.get("required", []):
        if name not in stated.get("required", []):
            misses.append(f"{path}.{name}: the tool requires it")
    for name, inner in model_node.get("properties", {}).items():
        if name not in stated.get("properties", {}):
            misses.append(f"{path}.{name}: not in the schema")
            continue
        _unstated(inner, stated["properties"][name], defs, f"{path}.{name}", misses)
    if "items" in model_node:
        _unstated(model_node["items"], stated.get("items", {}), defs, f"{path}[]", misses)


def test_the_input_schema_states_every_limit_the_tools_enforce(ada, client, lines):
    from app.features.agents import tools

    misses = []
    for name, tool in tools.TOOLS.items():
        model = tool.args.model_json_schema()
        _unstated(model, tools.SCHEMAS[name], model.get("$defs", {}), name, misses)
    agent = agent_for(ada, client)
    slides = {"slides": [{"id": "a", "kind": "lyric", "lines": ["x"]}]}
    item = agent.ok("create_item", kind="song", title="Song", content=slides)
    made = agent.ok("create_set", title="Sunday")
    in_code = [
        ("create_set", {"title": " "}, ["title"], "pattern", "\\S"),
        ("update_set", {"id": made["id"], "version": 1, "title": " "}, ["title"], "pattern", "\\S"),
        (
            "update_item",
            {"id": item["id"], "version": 1, "title": " "},
            ["title"],
            "pattern",
            "\\S",
        ),
        (
            "create_item",
            {"kind": "song", "title": "S", "content": {"slides": []}},
            ["content", "slides"],
            "minItems",
            1,
        ),
        (
            "update_item",
            {"id": item["id"], "version": 1, "content": {"slides": []}},
            ["content", "slides"],
            "minItems",
            1,
        ),
    ]
    for name, arguments, path, word, value in in_code:
        assert agent.call(name, **arguments)["isError"] is True, (name, path)
        stated = tools.SCHEMAS[name]
        for part in path:
            stated = stated["properties"][part]
        if stated.get(word) != value:
            misses.append(f"{name}.{'.'.join(path)}: {word} {value} is not stated")
    assert misses == []


def test_a_new_scripture_item_is_named_after_every_passage(ada, client, lines):
    agent = agent_for(ada, client)
    made = agent.ok(
        "create_item",
        kind="scripture",
        scripture={"references": ["John 3:16-17", "John 4:1-2"], "versions": ["ESV"]},
    )
    assert made["title"] == "John 3:16-17; 4:1-2 ESV"
    made = agent.ok(
        "create_item",
        kind="scripture",
        scripture={"references": ["John 3:16, 18"], "versions": ["ESV"]},
    )
    assert made["title"] == "John 3:16, 18 ESV"
    made = agent.ok(
        "create_item",
        kind="scripture",
        scripture={"references": ["John 3:16", "John 3:17"], "versions": ["KJV", "ESV"]},
    )
    assert made["title"] == "John 3:16, 17 KJV / ESV"


def test_an_agent_writes_a_song_in_two_languages_as_the_app_stores_it(ada, client, lines):
    from app.features.agents import guide

    agent = agent_for(ada, client)
    made = agent.ok("create_item", **guide.EXAMPLES["song_languages"])
    stored = ada.get(f"/api/items/{made['id']}").json()["content"]
    assert stored["songLayout"] == "multilang" and stored["langs"] == ["en", "es"]
    slide = stored["slides"][0]
    assert slide["lines"] == [
        "Christ, my Lord",
        "You are my song",
        "Cristo, mi Señor",
        "Tú eres mi canción",
    ]
    assert slide["lineLangs"] == ["en", "en", "es", "es"]
    assert slide["linesByLang"] == {
        "en": "Christ, my Lord\nYou are my song",
        "es": "Cristo, mi Señor\nTú eres mi canción",
    }
    shown_only_es = {
        "songLayout": "multilang",
        "langs": ["en", "es"],
        "langsShown": ["es"],
        "slides": [{"id": "a", "kind": "lyric", "linesByLang": {"en": "One\n", "es": "Uno\nDos"}}],
    }
    slide = agent.ok("update_item", id=made["id"], version=1, content=shown_only_es)
    stored = ada.get(f"/api/items/{made['id']}").json()["content"]["slides"][0]
    assert stored["lines"] == ["Uno", "Dos"] and stored["lineLangs"] == ["es", "es"]
    assert stored["linesByLang"] == {"en": "One\n", "es": "Uno\nDos"}

    def refused(**content):
        song = {"songLayout": "multilang", "langs": ["en", "es"], **content}
        return agent.refused("create_item", kind="song", title="S", content=song)

    uneven = refused(
        slides=[{"id": "a", "kind": "lyric", "linesByLang": {"en": "A\nB", "es": "A"}}]
    )
    assert uneven["field"] == "content.slides.0.linesByLang" and "same number" in uneven["message"]
    stray = refused(slides=[{"id": "a", "kind": "lyric", "linesByLang": {"fr": "Un"}}])
    assert "isn't in langs" in stray["message"]
    bare = refused(slides=[{"id": "a", "kind": "lyric", "lines": ["A"]}])
    assert "needs linesByLang" in bare["message"]
    code = agent.refused(
        "create_item",
        kind="song",
        title="S",
        content={"songLayout": "multilang", "langs": ["english"], "slides": [{"id": "a"}]},
    )
    assert code["field"] == "content.langs"
    assert '"en", "es"' in agent.call("guide", topic="song")["content"][0]["text"]


def test_the_guide_lists_the_versions_that_load_with_their_names(ada, client, lines, monkeypatch):
    monkeypatch.setattr(scripture_service, "readable_youversion", lambda: frozenset({12, 43}))
    agent = agent_for(ada, client)
    text = agent.call("guide", topic="scripture")["content"][0]["text"]
    assert "  ESV: English Standard Version\n" in text
    assert "  ASV: American Standard Version (YouVersion yv:12)" in text
    assert "CSBS" not in text and "other languages load here too" in text and "zh (" not in text
    chinese = agent.call("guide", topic="scripture", language="zh")["content"][0]["text"]
    assert "Versions that load here in zh:" in chinese and "yv:43" in chinese
    assert "  ESV:" not in chinese
    refused = agent.refused(
        "create_item",
        kind="scripture",
        scripture={"references": ["John 3:16"], "versions": ["ESVV"]},
    )
    assert refused["message"].startswith("Unknown version 'ESVV'. The nearest here: ESV")
    none = agent.refused(
        "create_item", kind="scripture", scripture={"references": ["John 3:16"], "versions": ["Q"]}
    )
    assert "Use an abbreviation such as" in none["message"]


def test_each_guide_topic_shows_only_what_its_kind_uses(ada, client, lines):
    agent = agent_for(ada, client)
    sizes = {}
    for name in ("song", "scripture", "message", "media", "set"):
        text = agent.call("guide", topic=name)["content"][0]["text"]
        sizes[name] = len(text)
    assert sizes["media"] < 400 and max(sizes.values()) < 6500, sizes
    media = agent.ok("guide", topic="media")
    assert "json_schema" not in media["content_shape"]
    song = agent.call("guide", topic="song")["content"][0]["text"]
    assert "pointType" not in song and "youtubeId" not in song and 'hiddenLangs"' not in song
    message = agent.call("guide", topic="message")["content"][0]["text"]
    assert "linesByLang" not in message and "songLayout" not in message
    set_rules = agent.call("guide", topic="set")["content"][0]["text"]
    assert "hidden_sections hides a section every time it comes round" in set_rules


def test_view_of_the_largest_set_stays_small_and_lists_every_item(ada, client, lines):
    from app.features.agents import tools

    long_line = "Holy holy holy Lord God almighty early in the morning our song shall rise to thee"
    made = []
    for n in range(20):
        slides = [
            {
                "id": f"s{k}",
                "kind": "lyric",
                "section": f"Section with a long name number {k // 3}",
                "lines": [long_line] * 9,
            }
            for k in range(36)
        ]
        title = f"{n} " + "A very long song title " * 13
        body = {"kind": "song", "title": title[:300], "content": {"slides": slides}}
        made.append(ada.post(f"/api/workspaces/{ada.personal}/items", json=body).json())
    keys = [f"Section with a long name number {k}#0" for k in range(12)]
    entries = [
        {
            "item_id": made[n % 20]["id"],
            "arrangement": (keys * 5)[:50],
            "hidden_sections": keys[:6],
        }
        for n in range(500)
    ]
    s = ada.post(
        f"/api/workspaces/{ada.personal}/sets", json={"title": "Everything", "entries": entries}
    ).json()
    agent = agent_for(ada, client)
    seen = []
    start = None
    sizes = []
    while True:
        result = agent.call("view", id=s["id"], **({"start": start} if start else {}))
        sizes.append(len(json.dumps(result, ensure_ascii=False)))
        data = result["structuredContent"]
        if not seen:
            assert result["content"][0]["text"].split("\n")[1].startswith("Preview link")
        seen += [e["n"] for e in data["entries"]]
        assert all(e["slides_with_warnings"] == 36 for e in data["entries"])
        assert all(len(e["warned_slides"]) == tools.WARNED_SHOWN for e in data["entries"])
        start = data["next_start"]
        if start is None:
            break
    assert seen == list(range(1, 501))
    assert max(sizes) < 20_000, sizes
    assert len(sizes) <= 200


def test_view_of_a_sunday_sized_set_is_one_short_answer(ada, client, lines):
    made = []
    for n in range(15):
        slides = [
            {
                "id": f"s{k}",
                "kind": "lyric",
                "section": ["Verse 1", "Chorus", "Verse 2", "Chorus", "Bridge"][k % 5],
                "lines": ["Holy holy holy Lord God almighty", "Early in the morning"] * 2,
            }
            for k in range(10 + (n % 3))
        ]
        body = {"kind": "song", "title": f"Song {n}", "content": {"slides": slides}}
        made.append(ada.post(f"/api/workspaces/{ada.personal}/items", json=body).json())
    s = ada.post(
        f"/api/workspaces/{ada.personal}/sets",
        json={"title": "Sunday", "entries": [{"item_id": m["id"]} for m in made]},
    ).json()
    result = agent_for(ada, client).call("view", id=s["id"])
    assert result["structuredContent"]["next_start"] is None
    assert len(result["structuredContent"]["entries"]) == 15
    assert len(json.dumps(result, ensure_ascii=False)) < 10_000


def test_listing_a_full_workspace_stays_small(ada, client, lines):
    from app.features.agents import tools

    for n in range(tools.LIST_LIMIT + 5):
        body = {"kind": "song", "title": f"{n} " + "Long title " * 27, "content": song()["content"]}
        ada.post(f"/api/workspaces/{ada.personal}/items", json=body)
    result = agent_for(ada, client).call("view")
    assert len(json.dumps(result, ensure_ascii=False)) < 20_000
    listed = result["structuredContent"]["items"]
    assert 20 < len(listed) < 100
    said = result["content"][0]["text"]
    assert f"Listed 0 of 0 sets and {len(listed)} of " in said and "search to narrow" in said


def test_an_items_own_template_is_not_suggested_and_the_agent_is_told_it_is_unused(
    ada, client, lines
):
    from app.features.agents import guide

    agent = agent_for(ada, client)
    for name in ("song", "scripture", "message"):
        assert "template" not in json.dumps(agent.ok("guide", topic=name))
    lyric = {"id": "a", "kind": "lyric", "section": "V", "lines": [f"Line {i}" for i in range(9)]}
    content = {"slides": [lyric], "template": {"fontScale": 0.8}}
    made = agent.ok("create_item", kind="song", title="Small", content=content)
    assert any("content.template is kept but not used" in n for n in made["notes"])
    plain = agent.ok("create_item", kind="song", title="Plain", content={"slides": [lyric]})
    assert made["warnings"] == plain["warnings"] and "notes" not in plain
    assert "template" not in guide.CONTENT_FIELDS["song"]


def test_warnings_say_what_present_does_and_when_they_are_only_a_guess():
    def said(*lines):
        return layout.warnings({"kind": "lyric", "lines": list(lines)})

    word = said("A" * 64)
    assert len(word) == 1 and "can't wrap, so it will be cut off at the edges" in word[0]
    assert "wrap onto two lines" not in word[0]

    hebrew = said("שלום עליכם מלאכי השרת מלאכי עליון ממלך מלכי המלכים הקדוש ב")
    assert hebrew[0] == "Line 1 is long and may wrap onto two lines"
    assert hebrew[-1] == layout.UNSURE and not any("will" in w for w in hebrew)

    twelve = said(*[f"L{i}" for i in range(12)])
    assert len(twelve) == 1 and "shrink a little" in twelve[0]
    assert "hard to read from the back" in twelve[0]
    eight = said(*["word " * 14] * 4)
    assert "hard to read from the back" in eight[0]
    assert eight[1] == (
        "Lines 1, 2, 3 and 4 are longer than about 55 characters and will wrap onto two lines"
    )
    assert said("Short", "lines") == []


def test_only_a_run_with_no_break_is_warned_cut_off():
    def said(line, **more):
        return layout.warnings({"kind": "lyric", "lines": [line], **more})

    cut = "can't wrap, so it will be cut off at the edges"
    two = "Line 1 is longer than about 55 characters and will wrap onto two lines"
    assert said("🙏" * 32) == [two]
    assert said("😀❤️🎉" * 11) == [two]
    assert said("耶穌愛我我知道因為聖經告訴我" * 3) == [two]
    assert said("主" * 40, lineLangs=["zh"]) == [two]
    assert said("well-" * 13 + "known") == [two]
    assert cut in said("A" * 64)[0]
    assert cut in said("1" * 64)[0]
    assert cut in said("🙏" + "A" * 64)[0]
    hangul = "하나님은우리의피난처시요힘이시니환난중에만날큰도움이시라" * 2
    assert said(hangul) == [two]
    assert cut in said(hangul, lineLangs=["ko"])[0]


def test_a_stale_save_names_the_version_it_is_now(ada, client, lines, monkeypatch):
    from app.features.agents import changes

    agent = agent_for(ada, client)
    item = agent.ok("create_item", kind="song", title="S", content=song()["content"])
    made = agent.ok("create_set", title="Set", items=[{"item_id": item["id"]}])
    keep_set = changes.keep_set
    entries = [{"item_id": item["id"]}]

    def person_saves_first(db, access, key, s):
        body = {"title": "By the person", "entries": entries, "version": 1}
        assert ada.put(f"/api/sets/{made['id']}", json=body).status_code == 200
        return keep_set(db, access, key, s)

    monkeypatch.setattr(changes, "keep_set", person_saves_first)
    error = agent.refused("update_set", id=made["id"], version=1, title="By the Agent")
    assert error["kind"] == "conflict" and "It is now version 2:" in error["message"]
    monkeypatch.setattr(changes, "keep_set", keep_set)
    error = agent.refused("update_set", id=made["id"], version=1, title="Again")
    assert "It is now version 2:" in error["message"]
    error = agent.refused("update_item", id=item["id"], version=4, title="Again")
    assert "It is now version 1:" in error["message"]


def both(result, *facts):
    text = "\n".join(c["text"] for c in result["content"])
    data = json.dumps(result["structuredContent"], ensure_ascii=False)
    for fact in facts:
        fact = str(fact)
        assert fact in text, f"{fact!r} is not in the text"
        assert fact in data, f"{fact!r} is not in structuredContent"


def test_text_and_structured_content_each_hold_what_a_client_needs(ada, client, lines, monkeypatch):
    from fastapi import HTTPException

    from app.features.agents import changes, tools

    monkeypatch.setattr(scripture_service, "readable_youversion", lambda: frozenset({12}))
    agent = agent_for(ada, client)

    both(agent.call("guide"), "An Item is a titled sequence", "lyric", "pointType")
    both(
        agent.call("guide", topic="scripture"),
        "English Standard Version",
        "American Standard Version",
        "yv:12",
        "other languages load here too",
    )
    both(agent.call("guide", topic="message"), "John 3:16-17", "fetched by the server")
    both(agent.call("guide", topic="media"), "image", "video")
    both(agent.call("guide", topic="set"), "hidden_sections hides a section")

    lyric = {"id": "a", "kind": "lyric", "section": "Verse 1", "lines": ["Amazing grace"]}
    crowded = {"id": "b", "kind": "lyric", "section": "Chorus", "lines": ["L"] * 9}
    content = {"slides": [lyric, crowded], "template": {"fontScale": 0.8}}
    made = agent.call("create_item", kind="song", title="Grace", content=content)
    data = made["structuredContent"]
    warning = layout.warnings(crowded)[0]
    both(made, data["id"], "Grace", warning, "content.template is kept", tools.VIEW_ITEM)

    view = agent.call("view", id=data["id"])
    shown = view["structuredContent"]
    assert shown["item"]["content"]["slides"][0]["lines"] == ["Amazing grace"]
    assert shown["slides"][0]["words"] == "Amazing grace"
    both(view, data["id"], "Amazing grace", "Verse 1#0", "Chorus#0", warning, shown["preview_url"])
    both(view, '"lines"', '"section"')

    updated = agent.call("update_item", id=data["id"], version=1, title="Grace 2")
    both(updated, "Grace 2", changes.KEPT)

    other = agent.ok("create_item", kind="song", title="Other", content=song()["content"])
    made_set = agent.call(
        "create_set",
        title="Sunday",
        items=[{"item_id": data["id"], "arrangement": ["Chorus#0", "Verse 1#0"]}],
    )
    set_id = made_set["structuredContent"]["id"]
    both(made_set, set_id, data["id"], tools.VIEW_SET)
    updated_set = agent.call(
        "update_set",
        id=set_id,
        version=1,
        items=[
            {"item_id": data["id"], "arrangement": ["Chorus#0", "Verse 1#0"]},
            {"item_id": other["id"]},
        ],
    )
    both(updated_set, other["id"], changes.KEPT)
    linked = agent.call("update_set", id=set_id, version=2, set_link="on")
    follow_url = linked["structuredContent"]["set_link"]["url"]
    both(linked, set_id, follow_url, tools.SET_LINK_READS)

    monkeypatch.setattr(tools, "SET_VIEW_CHARS", 10)
    seen = agent.call("view", id=set_id)
    both(
        seen,
        set_id,
        data["id"],
        warning,
        seen["structuredContent"]["preview_url"],
        follow_url,
        tools.SET_LINK_READS,
        tools.READ_ITEM,
        "call view with this id and start 2",
    )
    assert "arrangement Chorus#0, Verse 1#0" in seen["content"][0]["text"]
    assert seen["structuredContent"]["entries"][0]["arrangement"] == ["Chorus#0", "Verse 1#0"]
    monkeypatch.setattr(tools, "LIST_CHARS", 300)
    listed = agent.call("view")
    both(listed, set_id, "Sunday", "search to narrow it")

    assert "Set link on" in listed["content"][0]["text"]
    assert listed["structuredContent"]["sets"][0]["set_link"] is True
    unlinked = agent.call("update_set", id=set_id, version=2, set_link="off")
    both(unlinked, set_id, tools.SET_LINK_ENDED)
    assert "Set link off." in agent.call("view", id=set_id)["content"][0]["text"]

    gone = agent.call("delete_item", id=other["id"])
    both(gone, other["id"], "Sunday", set_id, tools.RESTORE)
    both(agent.call("delete_set", id=set_id), set_id, tools.RESTORE)

    refused = agent.call(
        "create_item", kind="scripture", scripture={"references": ["John 3:16"], "versions": ["X"]}
    )
    both(refused, "Unknown version 'X'", "scripture.versions.0")
    assert refused["isError"] is True

    def limit(call):
        raise HTTPException(429, {"message": "Too many calls", "retry_after": 42})

    monkeypatch.setattr(usage, "check", limit)
    both(agent.call("view"), "Wait 42 seconds", "nothing was done")
    monkeypatch.setattr(usage, "check", lambda call: None)

    made_key = make_key(ada, ada.personal).json()
    off = Agent(client, made_key["secret"])
    ada.delete(f"/api/agent-keys/{made_key['id']}")
    both(off.call("view"), "has been switched off, so nothing was done")


def test_an_agent_switches_a_set_link_on_and_off(ada, ben, client, lines):
    from app.features.agents import tools

    agent = agent_for(ada, client)
    item = agent.ok("create_item", kind="song", title="Holy", content=song()["content"])
    made = agent.ok("create_set", title="Sunday", items=[{"item_id": item["id"]}], set_link="on")
    link = made["set_link"]
    assert link["on"] is True and link["switched"] is True
    code = link["url"].rsplit("/follow/", 1)[1]
    assert ada.get(f"/api/sets/{made['id']}").json()["link"]["code"] == code
    followed = client.get(f"/api/public/follow/{code}")
    assert followed.status_code == 200 and followed.json()["set"]["title"] == "Sunday"

    again = agent.ok("update_set", id=made["id"], version=1, set_link="on")
    assert again["set_link"] == {**link, "switched": False}
    assert again["version"] == 1
    stale = agent.refused("update_set", id=made["id"], version=7, set_link="off")
    assert stale["kind"] == "conflict" and stale["field"] == "version"
    assert stale["message"] == tools.STALE_SET.format(now=1)

    def rows():
        listed = ada.get(f"/api/agent-changes?workspace_id={ada.personal}").json()
        return [(c["action"], c["set_link_on"]) for c in listed if c["target_id"] == made["id"]]

    assert rows() == [("link_on", True), ("made", False)]
    switched_on = ada.get(f"/api/agent-changes?workspace_id={ada.personal}").json()[0]
    undo = ada.post(f"/api/agent-changes/{switched_on['id']}/undo")
    assert undo.status_code == 400 and "nothing to undo" in undo.json()["detail"]

    off = agent.ok("update_set", id=made["id"], version=1, set_link="off")
    assert off["set_link"]["on"] is False and off["set_link"]["switched"] is True
    assert off["version"] == 1 and ada.get(f"/api/sets/{made['id']}").json()["version"] == 1
    gone = client.get(f"/api/public/follow/{code}")
    assert gone.status_code == 404 and gone.json()["detail"] == "This set link is switched off"
    assert rows() == [("link_off", False), ("link_on", False), ("made", False)]
    assert agent.ok("update_set", id=made["id"], version=1, set_link="off")["set_link"] == {
        "on": False,
        "url": None,
        "switched": False,
    }

    agent.ok("update_set", id=made["id"], version=1, set_link="on")
    assert ada.put(f"/api/sets/{made['id']}/link?replace=true").status_code == 200
    assert rows()[0] == ("link_on", False)

    saved = agent.ok("update_set", id=made["id"], version=1, title="Monday", set_link="off")
    assert saved["version"] == 2 and saved["set_link"]["switched"] is True
    assert [a for a, _ in rows()][:2] == ["link_off", "changed"]

    theirs = ben.post(f"/api/workspaces/{ben.personal}/sets", json={"title": "Ben's"}).json()
    refused = agent.refused("update_set", id=theirs["id"], version=1, set_link="on")
    assert refused["kind"] == "not_found"
    assert ben.get(f"/api/sets/{theirs['id']}").json()["link"] is None


def test_an_agent_is_told_the_preview_link_is_for_its_person_and_the_set_link_for_sharing(
    ada, client, lines
):
    from app.features.agents import guide, tools

    agent = agent_for(ada, client)
    listed = {t["name"]: t for t in agent.rpc("tools/list").json()["result"]["tools"]}
    for name in ("create_set", "update_set"):
        field = listed[name]["inputSchema"]["properties"]["set_link"]["description"]
        assert guide.TWO_LINKS in field
        assert "give the Preview link" in field and "band or the congregation" in field
        assert tools.SHARE_ONLY in listed[name]["description"]
    flat = " ".join(guide.overview().split())
    assert guide.TWO_LINKS in flat
    set_topic = " ".join(agent.call("guide", topic="set")["content"][0]["text"].split())
    assert guide.TWO_LINKS in set_topic
    assert guide.FOLLOWERS in set_topic and "which Slide is current" in set_topic
    item = agent.ok("create_item", kind="song", title="Holy", content=song()["content"])
    made = agent.call("create_set", title="Sunday", items=[{"item_id": item["id"]}])
    both(made, tools.VIEW_SET, "only for sharing the Set with other people")
    saved = agent.call("update_set", id=made["structuredContent"]["id"], version=1, title="Mon")
    both(saved, tools.VIEW_SET)


def test_a_live_set_keeps_its_set_link(ada, client, lines):
    from app.features.agents import guide, tools

    agent = agent_for(ada, client)
    item = agent.ok("create_item", kind="song", title="Holy", content=song()["content"])
    made = agent.ok("create_set", title="Sunday", items=[{"item_id": item["id"]}], set_link="on")
    code = made["set_link"]["url"].rsplit("/follow/", 1)[1]
    live = ada.post(f"/api/sets/{made['id']}/live").json()

    for more in ({}, {"title": "Monday"}):
        result = agent.call("update_set", id=made["id"], version=1, set_link="off", **more)
        error = result["structuredContent"]["error"]
        assert result["isError"] is True
        assert error["kind"] == "conflict" and error["field"] == "set_link"
        assert error["message"] == tools.LIVE_LINK
        assert tools.LIVE_LINK in result["content"][0]["text"]
    shown = ada.get(f"/api/sets/{made['id']}").json()
    assert shown["title"] == "Sunday" and shown["version"] == 1
    assert shown["link"]["code"] == code
    assert client.get(f"/api/public/follow/{code}").status_code == 200
    listed = ada.get(f"/api/agent-changes?workspace_id={ada.personal}").json()
    assert [c["action"] for c in listed if c["target_id"] == made["id"]] == ["link_on", "made"]
    assert agent.ok("update_set", id=made["id"], version=1, set_link="on")["set_link"]["on"]
    assert 'set_link "off" is refused' in guide.render("set")[0]

    assert ada.delete(f"/api/sets/{made['id']}/link").status_code == 204
    assert client.get(f"/api/public/follow/{code}").status_code == 404
    already = agent.call("update_set", id=made["id"], version=1, set_link="off")
    assert already["isError"] is False
    assert "The Set link was already off." in already["content"][0]["text"]
    assert already["structuredContent"]["set_link"] == {
        "on": False,
        "url": None,
        "switched": False,
    }
    renamed = agent.call("update_set", id=made["id"], version=1, set_link="off", title="Monday")
    assert renamed["structuredContent"]["error"]["field"] == "id"
    assert "being presented right now" in renamed["content"][0]["text"]
    assert ada.get(f"/api/sets/{made['id']}").json()["version"] == 1
    ada.post(f"/api/live/{live['id']}/end")
    agent.ok("update_set", id=made["id"], version=1, set_link="on")
    assert agent.ok("update_set", id=made["id"], version=1, set_link="off")["set_link"]["switched"]


def test_a_long_items_view_is_about_as_large_as_its_content(ada, client, lines):
    from app.features.agents import tools

    slides = [
        {
            "id": f"s{k}",
            "kind": "lyric",
            "section": ["Verse 1", "Chorus"][k % 2],
            "lines": ["Holy holy holy Lord God almighty", "Early in the morning"] * 2,
        }
        for k in range(200)
    ]
    slides[7]["lines"] = ["L"] * 9
    agent = agent_for(ada, client)
    made = agent.ok("create_item", kind="song", title="Long", content={"slides": slides})
    view = agent.call("view", id=made["id"])
    data = view["structuredContent"]
    whole = len(json.dumps(data["item"], ensure_ascii=False))
    assert whole > tools.LONG_ITEM_CHARS
    assert data["item"]["content"]["slides"] == agent.item(made["id"])["content"]["slides"]
    assert len(data["item"]["content"]["slides"]) == 200
    both(view, tools.LONG_ITEM, "Early in the morning", layout.warnings(slides[7])[0])
    assert [s["n"] for s in data["slides"]] == [8] and data["slides_with_warnings"] == 1
    assert len(view["content"][0]["text"]) < whole + 4_000
    assert len(json.dumps(data, ensure_ascii=False)) < whole + 4_000


def test_the_chord_rule_is_the_apps(ada):
    from app.features.items.content import chords

    fixtures = Path(__file__).parent / "fixtures"
    cases = json.loads((fixtures / "chords.json").read_text())
    expected = json.loads((fixtures / "chords-expected.json").read_text())
    songs = json.loads((fixtures.parents[2] / "frontend/public/songs-en.json").read_text())
    assert {t: chords.is_chord(t) for t in cases["tokens"]} == expected["tokens"]
    assert {line: chords.chords_in(line) for line in cases["lines"]} == expected["lines"]
    keys = {
        str(i): key
        for i, s in enumerate(songs)
        if (key := chords.guess_key(s["lyrics"].split("\n"))) is not None
    }
    assert keys == expected["keys"]


def test_the_guides_chord_lines_are_what_the_server_reads(ada, client, lines):
    from app.features.agents import guide
    from app.features.items.content import chords

    text = agent_for(ada, client).call("guide", topic="song")["content"][0]["text"]
    flat = " ".join(text.split())
    assert f'"{chords.EXAMPLE}"' in flat
    assert chords.chords_in(chords.EXAMPLE) == ["G", "D/F#", "G"]
    assert all(chords.is_chord(c) and f"({c})" in flat for c in chords.SAMPLES)
    assert ", ".join(chords.QUALITIES) in flat
    assert not chords.is_chord("Chorus") and not chords.is_chord("x2")
    assert not chords.is_chord("E♭")
    assert guide.CHORD_RULES in text
    assert "Chords show on the Sheet page by default" in flat
    assert "switch chords on" not in flat
    schema = agent_for(ada, client).ok("guide", topic="song")
    assert "hidden" not in json.dumps(schema["content_shape"]["json_schema"]["$defs"]["Chords"])


def test_an_agents_chords_are_shown_without_content_chords(ada, client, lines):
    agent = agent_for(ada, client)
    slides = [
        {
            "id": "v1",
            "kind": "lyric",
            "section": "Verse 1",
            "lines": ["Bless the (C)Lord O my (G)soul", "(D/F#)O my (Em7)soul (x2)"],
        },
        {
            "id": "c1",
            "kind": "lyric",
            "section": "Chorus",
            "lines": ["(Dsus4)Sing like (Bb)never (F#m)before", "(Chorus) (G)again"],
        },
    ]
    result = agent.call("create_item", kind="song", title="Reasons", content={"slides": slides})
    assert result["isError"] is False
    made = result["structuredContent"]
    stored = ada.get(f"/api/items/{made['id']}").json()["content"]
    assert stored["chords"] == {"key": "G", "display": "letters"}
    assert stored["slides"][0]["lines"][1] == "(D/F#)O my (Em7)soul (x2)"
    assert any("content.chords was left out" in n for n in made["notes"])
    assert '{"key": "G", "display": "letters"}' in result["content"][0]["text"]

    given = {"slides": slides, "chords": {"key": "D", "display": "numbers"}}
    kept = agent.ok("create_item", kind="song", title="Given", content=given)
    assert ada.get(f"/api/items/{kept['id']}").json()["content"]["chords"] == given["chords"]
    assert not any("content.chords" in n for n in kept.get("notes", []))

    plain = agent.ok("create_item", kind="song", title="Plain", content=song()["content"])
    assert "chords" not in ada.get(f"/api/items/{plain['id']}").json()["content"]

    two = agent.ok(
        "create_item",
        kind="song",
        title="Cristo",
        content={
            "songLayout": "multilang",
            "langs": ["es", "en"],
            "slides": [
                {
                    "id": "a",
                    "kind": "lyric",
                    "section": "Chorus",
                    "linesByLang": {
                        "es": "(Am)Cristo, mi Se(F)ñor\n(C)Tú eres mi can(G)ción",
                        "en": "Christ, my Lord\nYou are my song",
                    },
                }
            ],
        },
    )
    stored_two = ada.get(f"/api/items/{two['id']}").json()["content"]
    assert stored_two["chords"] == {"key": "C", "display": "letters"}

    changed = [dict(slides[0], lines=["Plain words now"])]
    v = ada.get(f"/api/items/{plain['id']}").json()["version"]
    agent.ok(
        "update_item",
        id=plain["id"],
        version=v,
        content={"slides": [*changed, {**slides[1], "id": "c9"}]},
    )
    assert ada.get(f"/api/items/{plain['id']}").json()["content"]["chords"]["display"] == "letters"
