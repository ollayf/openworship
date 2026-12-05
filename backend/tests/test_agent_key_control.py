import importlib.util
import json
from pathlib import Path

import pytest
from conftest import Person, song
from sqlalchemy import text
from test_agents import Agent, agent_for, group_with, make_key

from app.db import get_engine
from app.features.usage import service as usage

MIGRATION = (
    Path(__file__).resolve().parents[1] / "migrations" / "versions" / "0007_agent_changes.py"
)
SWITCHED_OFF = "isn't valid or has been switched off"
CRON = {"Authorization": "Bearer test-cron"}


@pytest.fixture(autouse=True)
def uncounted(monkeypatch):
    monkeypatch.setattr(usage, "check", lambda call: None)
    monkeypatch.setattr(usage, "record", lambda *a, **k: None)


@pytest.fixture
def cy(client):
    return Person(client, "cy@example.test", "")


def sql(statement, **params):
    with get_engine().begin() as conn:
        return conn.execute(text(statement), params)


def refusal(agent):
    r = agent.rpc("tools/list")
    assert r.status_code == 401, r.text
    called = agent.rpc("tools/call", {"name": "view", "arguments": {}})
    assert called.status_code == 200 and called.json()["result"]["isError"] is True, called.text
    assert "nothing was done" in called.json()["result"]["content"][0]["text"]
    return r.json()["error"]["message"]


def works(agent):
    r = agent.rpc("tools/call", {"name": "view", "arguments": {}})
    return r.status_code == 200 and r.json()["result"]["isError"] is False


def join(owner, other, group, role="member"):
    code = owner.post(f"/api/workspaces/{group}/invitations", json={"role": role}).json()["code"]
    assert other.post(f"/api/invitations/{code}/accept").status_code == 200


def changes(person, workspace=None):
    r = person.get("/api/agent-changes", params={"workspace_id": workspace} if workspace else None)
    assert r.status_code == 200, r.text
    return r.json()


def test_a_demoted_admins_keys_are_switched_off_for_good(ada, ben, client):
    g = group_with(ada, ben, "admin")
    agent = agent_for(ben, client, g)
    personal = agent_for(ben, client)
    assert works(agent)
    ada.patch(f"/api/workspaces/{g}/members/{ben.id}", json={"role": "member"})
    assert SWITCHED_OFF in refusal(agent)
    assert [k["workspace_kind"] for k in ben.get("/api/agent-keys").json()] == ["personal"]
    ada.patch(f"/api/workspaces/{g}/members/{ben.id}", json={"role": "admin"})
    assert SWITCHED_OFF in refusal(agent)
    assert works(agent_for(ben, client, g))
    assert works(personal)


def test_a_removed_persons_keys_stay_off_after_they_rejoin(ada, ben, client):
    g = group_with(ada, ben, "admin")
    agent = agent_for(ben, client, g)
    assert ada.delete(f"/api/workspaces/{g}/members/{ben.id}").status_code == 204
    assert SWITCHED_OFF in refusal(agent)
    join(ada, ben, g, "admin")
    assert SWITCHED_OFF in refusal(agent)
    assert ben.get("/api/agent-keys").json() == []
    assert works(agent_for(ben, client, g))


def test_a_person_who_leaves_loses_their_keys_for_good(ada, ben, client):
    g = group_with(ada, ben, "admin")
    agent = agent_for(ben, client, g)
    assert ben.delete(f"/api/workspaces/{g}/members/{ben.id}").status_code == 204
    assert SWITCHED_OFF in refusal(agent)
    join(ada, ben, g, "admin")
    assert SWITCHED_OFF in refusal(agent)


def test_handing_the_group_over_keeps_the_old_owners_key_until_they_drop_below_admin(
    ada, ben, client
):
    g = group_with(ada, ben, "admin")
    agent = agent_for(ada, client, g)
    assert ada.post(f"/api/workspaces/{g}/transfer", json={"user_id": ben.id}).status_code == 200
    assert works(agent)
    ben.patch(f"/api/workspaces/{g}/members/{ada.id}", json={"role": "member"})
    assert SWITCHED_OFF in refusal(agent)


def test_the_key_check_still_refuses_a_person_without_the_right(ada, ben, client):
    g = group_with(ada, ben, "admin")
    agent = agent_for(ben, client, g)
    sql(
        "update memberships set role = 'member' where user_id = :u and workspace_id = :w",
        u=ben.id,
        w=g,
    )
    assert "Owner or Admin" in refusal(agent)
    sql("delete from memberships where user_id = :u and workspace_id = :w", u=ben.id, w=g)
    assert "no longer in its workspace" in refusal(agent)


def test_the_migration_switches_off_keys_whose_person_already_lost_the_right(ada, ben, cy, client):
    g = group_with(ada, ben, "admin")
    join(ada, cy, g, "admin")
    kept = [agent_for(ada, client, g), agent_for(ada, client), agent_for(ben, client, g)]
    demoted = agent_for(cy, client, g)
    sql(
        "update memberships set role = 'member' where user_id = :u and workspace_id = :w",
        u=cy.id,
        w=g,
    )
    spec = importlib.util.spec_from_file_location("m0007", MIGRATION)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    assert mod.down_revision == "0006"
    sql(mod.SWITCH_OFF_KEYS_WITHOUT_THE_RIGHT)
    sql(
        "update memberships set role = 'admin' where user_id = :u and workspace_id = :w",
        u=cy.id,
        w=g,
    )
    assert SWITCHED_OFF in refusal(demoted)
    assert all(works(a) for a in kept)


def test_the_owner_sees_every_live_key_in_the_group(ada, ben, cy, client):
    g = group_with(ada, ben, "admin")
    join(ada, cy, g, "admin")
    mine = make_key(ada, g, "Ada's").json()
    bens = make_key(ben, g, "Ben's").json()
    off = make_key(ben, g, "Old").json()
    ben.delete(f"/api/agent-keys/{off['id']}")
    make_key(ben, ben.personal, "Private")
    nameless = make_key(cy, g, "Cy's").json()
    Agent(client, bens["secret"]).ok("view")

    r = ada.get(f"/api/workspaces/{g}/agent-keys")
    assert r.status_code == 200
    listed = {k["id"]: k for k in r.json()}
    assert set(listed) == {mine["id"], bens["id"], nameless["id"]}
    shown = listed[bens["id"]]
    assert shown["name"] == "Ben's" and shown["hint"] == bens["hint"]
    assert shown["person_name"] == "ben" and shown["mine"] is False
    assert shown["created_at"] and shown["last_used_at"]
    assert shown["workspace_id"] == g and shown["workspace_name"] == "Band"
    assert listed[mine["id"]]["mine"] is True and listed[mine["id"]]["last_used_at"] is None
    assert listed[nameless["id"]]["person_name"] == "No name"
    assert "example.test" not in r.text and "secret" not in r.text and "key_hash" not in r.text


def test_only_the_owner_sees_everyones_keys(ada, ben, cy, client):
    g = group_with(ada, ben, "admin")
    make_key(ada, g)
    r = ben.get(f"/api/workspaces/{g}/agent-keys")
    assert r.status_code == 403 and "Only the Owner" in r.json()["detail"]
    assert [k["workspace_id"] for k in ben.get("/api/agent-keys").json()] == []
    assert cy.get(f"/api/workspaces/{g}/agent-keys").status_code == 404
    join(ada, cy, g)
    assert cy.get(f"/api/workspaces/{g}/agent-keys").status_code == 403
    assert ada.get(f"/api/workspaces/{ada.personal}/agent-keys").status_code == 403
    assert client.get(f"/api/workspaces/{g}/agent-keys").status_code == 401


def test_the_owner_can_switch_off_anyones_key_in_the_group(ada, ben, cy, client):
    g = group_with(ada, ben, "admin")
    bens = make_key(ben, g).json()
    adas = make_key(ada, g).json()
    private = make_key(ben, ben.personal).json()
    other = cy.post("/api/workspaces", json={"name": "Elsewhere"}).json()["id"]

    assert ben.delete(f"/api/agent-keys/{adas['id']}").status_code == 404
    assert cy.delete(f"/api/agent-keys/{bens['id']}").status_code == 404
    assert ada.delete(f"/api/agent-keys/{private['id']}").status_code == 404
    assert works(Agent(client, bens["secret"]))

    assert ada.delete(f"/api/agent-keys/{bens['id']}").status_code == 204
    assert SWITCHED_OFF in refusal(Agent(client, bens["secret"]))
    assert [k["id"] for k in ada.get(f"/api/workspaces/{g}/agent-keys").json()] == [adas["id"]]
    assert [k["id"] for k in ben.get("/api/agent-keys").json()] == [private["id"]]
    assert ada.delete(f"/api/agent-keys/{bens['id']}").status_code == 404
    assert cy.get(f"/api/workspaces/{other}/agent-keys").json() == []


def test_a_former_owner_can_no_longer_switch_off_other_peoples_keys(ada, ben, client):
    g = group_with(ada, ben, "admin")
    bens = make_key(ben, g).json()
    ada.post(f"/api/workspaces/{g}/transfer", json={"user_id": ben.id})
    assert ada.delete(f"/api/agent-keys/{bens['id']}").status_code == 404
    assert ada.get(f"/api/workspaces/{g}/agent-keys").status_code == 403
    assert ben.get(f"/api/workspaces/{g}/agent-keys").status_code == 200


def test_an_agents_change_to_an_item_can_be_undone(ada, client):
    before = ada.post(f"/api/workspaces/{ada.personal}/items", json=song()).json()
    agent = agent_for(ada, client)
    content = {"slides": [{"id": "n", "kind": "lyric", "section": "Chorus", "lines": ["New"]}]}
    result = agent.call(
        "update_item", id=before["id"], version=1, title="Renamed by Agent", content=content
    )
    said = result["content"][0]["text"]
    assert "kept for 30 days" in said and "Settings, Agent access" in said
    assert ada.get(f"/api/items/{before['id']}").json()["content"]["slides"][0]["lines"] == ["New"]

    listed = changes(ada, ada.personal)
    assert len(listed) == 1
    change = listed[0]
    assert change["target_kind"] == "item" and change["target_id"] == before["id"]
    assert change["name"] == "Renamed by Agent" and change["key_name"] == "Claude"
    assert change["name_before"] == "Amazing Grace"
    assert change["person_name"] == "ada" and change["mine"] is True
    assert change["target_state"] == "present" and change["undone_at"] is None
    assert change["workspace_id"] == ada.personal and change["created_at"]
    assert "example.test" not in json.dumps(listed)

    r = ada.post(f"/api/agent-changes/{change['id']}/undo")
    assert r.status_code == 200, r.text
    assert r.json()["undone_at"] and r.json()["name"] == "Amazing Grace"
    after = ada.get(f"/api/items/{before['id']}").json()
    assert after["title"] == before["title"] and after["content"] == before["content"]
    assert after["kind"] == before["kind"] and after["version"] == 3
    assert after["updated_at"] > before["updated_at"] and after["updated_by"] == ada.id
    synced = ada.get(
        f"/api/workspaces/{ada.personal}/items", params={"since": before["updated_at"]}
    ).json()
    assert [i["version"] for i in synced] == [3]

    again = changes(ada)
    assert len(again) == 1 and again[0]["undone_at"] is not None
    r = ada.post(f"/api/agent-changes/{change['id']}/undo")
    assert r.status_code == 400 and "already been undone" in r.json()["detail"]
    assert ada.get(f"/api/items/{before['id']}").json()["version"] == 3


def test_undo_asks_first_when_the_item_was_changed_again(ada, client):
    before = ada.post(f"/api/workspaces/{ada.personal}/items", json=song()).json()
    agent = agent_for(ada, client)
    agent.ok("update_item", id=before["id"], version=1, title="By Agent")
    later = {"title": "By Ada", "content": before["content"], "version": 2}
    assert ada.put(f"/api/items/{before['id']}", json=later).status_code == 200
    change = changes(ada)[0]

    r = ada.post(f"/api/agent-changes/{change['id']}/undo")
    assert r.status_code == 409
    assert r.json()["detail"] == {
        "message": "This item was changed again after the Agent's change",
        "changed": True,
        "live": False,
    }
    assert ada.get(f"/api/items/{before['id']}").json()["title"] == "By Ada"
    assert changes(ada)[0]["undone_at"] is None
    r = ada.post(f"/api/agent-changes/{change['id']}/undo", params={"force": "false"})
    assert r.status_code == 409

    r = ada.post(f"/api/agent-changes/{change['id']}/undo", params={"force": "true"})
    assert r.status_code == 200 and r.json()["undone_at"]
    after = ada.get(f"/api/items/{before['id']}").json()
    assert after["title"] == "Amazing Grace" and after["version"] == 4


def test_an_agents_change_to_a_set_can_be_undone(ada, client):
    ws = ada.personal
    one = ada.post(f"/api/workspaces/{ws}/items", json=song("One")).json()
    two = ada.post(f"/api/workspaces/{ws}/items", json=song("Two")).json()
    entries = [
        {"item_id": one["id"], "arrangement": ["Verse 1#0", "Verse 1#0"]},
        {"item_id": two["id"], "hidden_sections": ["Verse 1#0"]},
    ]
    before = ada.post(
        f"/api/workspaces/{ws}/sets", json={"title": "Sunday", "entries": entries}
    ).json()
    agent = agent_for(ada, client)
    result = agent.call(
        "update_set", id=before["id"], version=1, title="Monday", items=[{"item_id": two["id"]}]
    )
    assert "kept for 30 days" in result["content"][0]["text"]
    assert len(ada.get(f"/api/sets/{before['id']}").json()["entries"]) == 1

    change = changes(ada)[0]
    assert change["target_kind"] == "set" and change["name"] == "Monday"
    r = ada.post(f"/api/agent-changes/{change['id']}/undo")
    assert r.status_code == 200, r.text
    after = ada.get(f"/api/sets/{before['id']}").json()
    assert after["title"] == "Sunday" and after["version"] == 3

    def shape(entries):
        return [{k: v for k, v in e.items() if k != "id"} for e in entries]

    assert shape(after["entries"]) == shape(before["entries"])
    assert not {e["id"] for e in after["entries"]} & {e["id"] for e in before["entries"]}


def test_undoing_a_set_works_when_its_old_entry_ids_are_used_elsewhere(ada, client):
    ws = ada.personal
    one = ada.post(f"/api/workspaces/{ws}/items", json=song("One")).json()
    made = ada.post(
        f"/api/workspaces/{ws}/sets", json={"title": "S", "entries": [{"item_id": one["id"]}]}
    ).json()
    old = made["entries"][0]["id"]
    agent_for(ada, client).ok("update_set", id=made["id"], version=1, items=[])
    taken = ada.post(
        f"/api/workspaces/{ws}/sets",
        json={"title": "Other", "entries": [{"id": old, "item_id": one["id"]}]},
    ).json()
    assert taken["entries"][0]["id"] == old
    r = ada.post(f"/api/agent-changes/{changes(ada)[0]['id']}/undo")
    assert r.status_code == 200, r.text
    after = ada.get(f"/api/sets/{made['id']}").json()
    assert [e["item_id"] for e in after["entries"]] == [one["id"]]
    assert after["entries"][0]["id"] != old


def test_undoing_a_set_asks_for_its_deleted_items_to_be_restored_first(ada, client):
    ws = ada.personal
    one = ada.post(f"/api/workspaces/{ws}/items", json=song("One")).json()
    two = ada.post(f"/api/workspaces/{ws}/items", json=song("Two")).json()
    hidden = ada.post(f"/api/workspaces/{ws}/items", json=song("Hidden")).json()
    entries = [{"item_id": x["id"]} for x in (one, hidden, two)]
    made = ada.post(f"/api/workspaces/{ws}/sets", json={"title": "S", "entries": entries}).json()
    ada.delete(f"/api/items/{hidden['id']}")
    agent_for(ada, client).ok("update_set", id=made["id"], version=1, items=[])
    change = changes(ada)[0]["id"]

    ada.delete(f"/api/items/{one['id']}")
    r = ada.post(f"/api/agent-changes/{change}/undo")
    assert r.status_code == 400
    assert r.json()["detail"].startswith("1 of this set's items is in Recently deleted")
    assert "Restore it first" in r.json()["detail"]
    ada.delete(f"/api/items/{two['id']}")
    r = ada.post(f"/api/agent-changes/{change}/undo")
    assert r.status_code == 400
    assert r.json()["detail"].startswith("2 of this set's items are in Recently deleted")
    assert changes(ada)[0]["undone_at"] is None
    assert ada.get(f"/api/sets/{made['id']}").json()["entries"] == []

    ada.post(f"/api/items/{one['id']}/restore")
    ada.post(f"/api/items/{two['id']}/restore")
    r = ada.post(f"/api/agent-changes/{change}/undo")
    assert r.status_code == 200, r.text
    after = ada.get(f"/api/sets/{made['id']}").json()
    assert [e["item_id"] for e in after["entries"]] == [one["id"], two["id"]]


def test_undoing_a_set_without_its_deleted_items_needs_force(ada, client):
    ws = ada.personal
    one = ada.post(f"/api/workspaces/{ws}/items", json=song("One")).json()
    two = ada.post(f"/api/workspaces/{ws}/items", json=song("Two")).json()
    entries = [{"item_id": one["id"]}, {"item_id": two["id"]}]
    made = ada.post(f"/api/workspaces/{ws}/sets", json={"title": "S", "entries": entries}).json()
    agent_for(ada, client).ok("update_set", id=made["id"], version=1, items=[])
    ada.delete(f"/api/items/{one['id']}")
    change = changes(ada)[0]["id"]
    assert ada.post(f"/api/agent-changes/{change}/undo").status_code == 400
    r = ada.post(f"/api/agent-changes/{change}/undo", params={"force": "true"})
    assert r.status_code == 200, r.text
    after = ada.get(f"/api/sets/{made['id']}").json()
    assert [e["item_id"] for e in after["entries"]] == [two["id"]]


def test_undo_asks_first_while_the_target_is_live(ada, client):
    ws = ada.personal
    item = ada.post(f"/api/workspaces/{ws}/items", json=song()).json()
    made = ada.post(
        f"/api/workspaces/{ws}/sets", json={"title": "Sunday", "entries": [{"item_id": item["id"]}]}
    ).json()
    agent = agent_for(ada, client)
    agent.ok("update_item", id=item["id"], version=1, title="Item by Agent")
    agent.ok("update_set", id=made["id"], version=1, title="Set by Agent")
    by_kind = {c["target_kind"]: c["id"] for c in changes(ada)}
    live = ada.post(f"/api/sets/{made['id']}/live").json()

    r = ada.post(f"/api/agent-changes/{by_kind['set']}/undo")
    assert r.status_code == 409
    assert r.json()["detail"] == {
        "message": "This set is live on a Screen right now",
        "changed": False,
        "live": True,
    }
    r = ada.post(f"/api/agent-changes/{by_kind['item']}/undo")
    assert r.status_code == 409 and r.json()["detail"]["live"] is True
    assert r.json()["detail"]["message"] == (
        "This item is in a set that is live on a Screen right now"
    )
    current = ada.get(f"/api/items/{item['id']}").json()
    ada.put(
        f"/api/items/{item['id']}",
        json={"title": "By Ada", "content": current["content"], "version": current["version"]},
    )
    r = ada.post(f"/api/agent-changes/{by_kind['item']}/undo")
    assert r.status_code == 409
    assert r.json()["detail"] == {
        "message": "This item is in a set that is live on a Screen right now, and it was "
        "changed again after the Agent's change",
        "changed": True,
        "live": True,
    }
    assert ada.get(f"/api/items/{item['id']}").json()["title"] == "By Ada"
    assert all(c["undone_at"] is None for c in changes(ada))

    r = ada.post(f"/api/agent-changes/{by_kind['item']}/undo", params={"force": "true"})
    assert r.status_code == 200 and ada.get(f"/api/items/{item['id']}").json()["title"] == (
        "Amazing Grace"
    )
    ada.post(f"/api/live/{live['id']}/end")
    r = ada.post(f"/api/agent-changes/{by_kind['set']}/undo")
    assert r.status_code == 200 and ada.get(f"/api/sets/{made['id']}").json()["title"] == "Sunday"


def test_undo_says_so_when_the_target_is_deleted_or_gone(ada, client):
    ws = ada.personal
    item = ada.post(f"/api/workspaces/{ws}/items", json=song()).json()
    made = ada.post(f"/api/workspaces/{ws}/sets", json={"title": "Sunday", "entries": []}).json()
    agent = agent_for(ada, client)
    agent.ok("update_item", id=item["id"], version=1, title="Changed")
    agent.ok("update_set", id=made["id"], version=1, title="Changed set")
    ada.delete(f"/api/items/{item['id']}")
    ada.delete(f"/api/sets/{made['id']}")

    by_kind = {c["target_kind"]: c for c in changes(ada)}
    assert {c["target_state"] for c in by_kind.values()} == {"deleted"}
    r = ada.post(f"/api/agent-changes/{by_kind['item']['id']}/undo", params={"force": "true"})
    assert r.status_code == 400 and "This item is in Recently deleted" in r.json()["detail"]
    r = ada.post(f"/api/agent-changes/{by_kind['set']['id']}/undo")
    assert r.status_code == 400 and "This set is in Recently deleted" in r.json()["detail"]

    ada.post(f"/api/sets/{made['id']}/restore")
    r = ada.post(f"/api/agent-changes/{by_kind['set']['id']}/undo", params={"force": "true"})
    assert r.status_code == 200 and ada.get(f"/api/sets/{made['id']}").json()["title"] == "Sunday"

    sql("update items set deleted_at = now() - interval '31 days'")
    assert {c["target_kind"]: c for c in changes(ada)}["item"]["target_state"] == "gone"
    r = ada.post(f"/api/agent-changes/{by_kind['item']['id']}/undo")
    assert r.status_code == 404 and "no longer exists" in r.json()["detail"]
    assert client.get("/api/maintenance/purge", headers=CRON).json()["items"] == 1
    gone = {c["target_kind"]: c for c in changes(ada)}["item"]
    assert gone["target_state"] == "gone" and gone["name"] == "Amazing Grace"
    assert gone["undone_at"] is None
    r = ada.post(f"/api/agent-changes/{gone['id']}/undo")
    assert r.status_code == 404 and "This item no longer exists" in r.json()["detail"]


def test_only_updates_that_happened_are_kept(ada, client):
    item = ada.post(f"/api/workspaces/{ada.personal}/items", json=song()).json()
    agent = agent_for(ada, client)
    assert agent.refused("update_item", id=item["id"], version=7, title="Stale")["kind"] == (
        "conflict"
    )
    bad = {"slides": [{"bad": 1}]}
    assert agent.refused("update_item", id=item["id"], version=1, content=bad)["kind"] == "invalid"
    made = agent.ok("create_item", kind="song", title="New", content=song()["content"])
    listed = agent.ok("create_set", title="S", items=[{"item_id": made["id"]}])
    assert agent.refused("update_set", id=listed["id"], version=9, title="Stale")["kind"] == (
        "conflict"
    )
    agent.ok("delete_set", id=listed["id"])
    agent.ok("delete_item", id=made["id"])
    assert [(c["action"], c["target_kind"], c["name"]) for c in changes(ada)] == [
        ("deleted", "item", "New"),
        ("deleted", "set", "S"),
        ("made", "set", "S"),
        ("made", "item", "New"),
    ]
    assert sql("select count(*) from agent_changes where action = 'changed'").scalar() == 0

    agent.ok("update_item", id=item["id"], version=1, title="Once")
    assert changes(ada)[0]["action"] == "changed"
    ada.post(f"/api/agent-changes/{changes(ada)[0]['id']}/undo")
    assert len(changes(ada)) == 5
    stored = sql(
        "select version_after, name_before, before from agent_changes where action = 'changed'"
    ).one()
    assert stored.version_after == 2 and stored.name_before == "Amazing Grace"
    assert stored.before == {"kind": "song", "title": "Amazing Grace", "content": item["content"]}


def test_the_owner_sees_everyones_changes_and_others_only_their_own(ada, ben, cy, client):
    g = group_with(ada, ben, "admin")
    join(ada, cy, g)
    item = ada.post(f"/api/workspaces/{g}/items", json=song()).json()
    own = ada.post(f"/api/workspaces/{ada.personal}/items", json=song("Mine")).json()
    agent_for(ben, client, g).ok("update_item", id=item["id"], version=1, title="By Ben's Agent")
    agent_for(ada, client).ok("update_item", id=own["id"], version=1, title="By Ada's Agent")

    seen = changes(ada, g)
    assert [(c["person_name"], c["mine"], c["workspace_name"]) for c in seen] == [
        ("ben", False, "Band")
    ]
    assert {c["workspace_kind"] for c in changes(ada)} == {"group", "personal"}
    assert [c["id"] for c in changes(ben)] == [seen[0]["id"]]
    assert changes(ben, g)[0]["mine"] is True
    assert changes(cy) == [] and changes(cy, g) == []
    assert ben.get("/api/agent-changes", params={"workspace_id": ada.personal}).status_code == 404
    assert cy.post(f"/api/agent-changes/{seen[0]['id']}/undo").status_code == 404
    assert client.get("/api/agent-changes").status_code == 401

    ada.patch(f"/api/workspaces/{g}/members/{ben.id}", json={"role": "member"})
    assert [c["id"] for c in changes(ben, g)] == [seen[0]["id"]]
    ada.delete(f"/api/workspaces/{g}/members/{ben.id}")
    assert changes(ben) == []
    assert ben.post(f"/api/agent-changes/{seen[0]['id']}/undo").status_code == 404

    r = ada.post(f"/api/agent-changes/{seen[0]['id']}/undo")
    assert r.status_code == 200 and r.json()["person_name"] == "ben"
    after = ada.get(f"/api/items/{item['id']}").json()
    assert after["title"] == "Amazing Grace" and after["updated_by"] == ada.id


def test_a_change_outlives_its_key(ada, client):
    item = ada.post(f"/api/workspaces/{ada.personal}/items", json=song()).json()
    made = make_key(ada, ada.personal, "Short-lived").json()
    Agent(client, made["secret"]).ok("update_item", id=item["id"], version=1, title="Changed")
    ada.delete(f"/api/agent-keys/{made['id']}")
    assert changes(ada)[0]["key_name"] == "Short-lived"
    sql("delete from agent_keys")
    kept = changes(ada)
    assert len(kept) == 1 and kept[0]["key_name"] == ""
    assert ada.post(f"/api/agent-changes/{kept[0]['id']}/undo").status_code == 200


def test_changes_are_kept_for_thirty_days(ada, client):
    ws = ada.personal
    old = ada.post(f"/api/workspaces/{ws}/items", json=song("Old")).json()
    new = ada.post(f"/api/workspaces/{ws}/items", json=song("New")).json()
    agent = agent_for(ada, client)
    agent.ok("update_item", id=old["id"], version=1, title="Old changed")
    old_change = changes(ada)[0]["id"]
    sql("update agent_changes set created_at = now() - interval '31 days'")
    agent.ok("update_item", id=new["id"], version=1, title="New changed")

    assert [c["name"] for c in changes(ada)] == ["New changed"]
    assert ada.post(f"/api/agent-changes/{old_change}/undo").status_code == 404
    purged = client.get("/api/maintenance/purge", headers=CRON).json()
    assert purged["agent_changes"] == 1
    assert sql("select count(*) from agent_changes").scalar() == 1
    assert ada.get(f"/api/items/{old['id']}").json()["title"] == "Old changed"


def test_the_guide_tells_the_agent_about_undo(ada, client):
    agent = agent_for(ada, client)
    overview = agent.ok("guide")["overview"]
    assert "keep the previous version for 30 days" in overview
    assert "Settings, Agent access" in overview
    assert len(agent.rpc("tools/list").json()["result"]["tools"]) == 8


def statements(during):
    from sqlalchemy import event

    seen = []

    def note(conn, cursor, statement, parameters, context, executemany):
        seen.append(statement)

    event.listen(get_engine(), "before_cursor_execute", note)
    try:
        during()
    finally:
        event.remove(get_engine(), "before_cursor_execute", note)
    return seen


def test_the_list_comes_in_pages_and_never_loads_the_kept_copies(ada, client):
    item = ada.post(f"/api/workspaces/{ada.personal}/items", json=song()).json()
    agent = agent_for(ada, client)
    agent.ok("update_item", id=item["id"], version=1, title="First")
    sql(
        "insert into agent_changes (id, workspace_id, user_id, agent_key_id, target_kind, "
        "target_id, name_before, before, version_after, created_at) "
        "select gen_random_uuid(), workspace_id, user_id, agent_key_id, target_kind, "
        "gen_random_uuid(), 'Row ' || n, before, version_after, "
        "created_at - make_interval(mins => n) from agent_changes, generate_series(1, 60) n"
    )

    first = changes(ada)
    assert len(first) == 50 and first[0]["name_before"] == "Amazing Grace"
    assert [c["name_before"] for c in first[1:3]] == ["Row 1", "Row 2"]
    more = ada.get("/api/agent-changes", params={"before": first[-1]["created_at"]}).json()
    assert [c["name_before"] for c in more] == [f"Row {n}" for n in range(50, 61)]
    assert not {c["id"] for c in first} & {c["id"] for c in more}
    few = ada.get("/api/agent-changes", params={"limit": 2}).json()
    assert [c["id"] for c in few] == [c["id"] for c in first[:2]]
    assert ada.get("/api/agent-changes", params={"limit": 0}).status_code == 422
    assert ada.get("/api/agent-changes", params={"limit": 201}).status_code == 422
    assert ada.get("/api/agent-changes", params={"before": "soon"}).status_code == 422

    ran = statements(lambda: changes(ada))
    listing = [s for s in ran if "agent_changes" in s]
    assert listing and all("agent_changes.before" not in s for s in listing)


def test_changes_made_at_the_same_moment_are_not_lost_at_a_page_edge(ada, client):
    item = ada.post(f"/api/workspaces/{ada.personal}/items", json=song()).json()
    agent_for(ada, client).ok("update_item", id=item["id"], version=1, title="First")
    sql(
        "insert into agent_changes (id, workspace_id, user_id, agent_key_id, target_kind, "
        "target_id, name_before, before, version_after, created_at) "
        "select gen_random_uuid(), workspace_id, user_id, agent_key_id, target_kind, "
        "gen_random_uuid(), 'Row ' || n, before, version_after, created_at "
        "from agent_changes, generate_series(1, 6) n"
    )
    every = {c["id"] for c in changes(ada)}
    assert len(every) == 7

    seen: list[str] = []
    page = ada.get("/api/agent-changes", params={"limit": 2}).json()
    while page:
        seen += [c["id"] for c in page]
        last = page[-1]
        page = ada.get(
            "/api/agent-changes",
            params={"limit": 2, "before": last["created_at"], "last_id": last["id"]},
        ).json()
    assert len(seen) == len(set(seen)) == 7 and set(seen) == every

    old_client = ada.get("/api/agent-changes", params={"before": last["created_at"]}).json()
    assert old_client == []
    assert ada.get("/api/agent-changes", params={"last_id": "x"}).status_code == 422


def test_a_change_survives_its_person_deleting_their_account(ada, ben, client):
    g = group_with(ada, ben, "admin")
    item = ada.post(f"/api/workspaces/{g}/items", json=song()).json()
    agent_for(ben, client, g).ok("update_item", id=item["id"], version=1, title="By Ben's Agent")
    assert ben.delete("/api/me").status_code == 204

    seen = changes(ada, g)
    assert len(seen) == 1
    assert seen[0]["person_name"] == "Someone who left" and seen[0]["mine"] is False
    assert seen[0]["key_name"] == "" and seen[0]["name_before"] == "Amazing Grace"
    assert sql("select user_id, agent_key_id from agent_changes").one() == (None, None)
    r = ada.post(f"/api/agent-changes/{seen[0]['id']}/undo")
    assert r.status_code == 200 and r.json()["person_name"] == "Someone who left"
    assert ada.get(f"/api/items/{item['id']}").json()["title"] == "Amazing Grace"


def test_at_most_twenty_changes_are_kept_for_one_target(ada, client):
    ws = ada.personal
    item = ada.post(f"/api/workspaces/{ws}/items", json=song("T0")).json()
    other = ada.post(f"/api/workspaces/{ws}/items", json=song("Other")).json()
    agent = agent_for(ada, client)
    agent.ok("update_item", id=other["id"], version=1, title="Other changed")
    for n in range(1, 23):
        agent.ok("update_item", id=item["id"], version=n, title=f"T{n}")

    kept = [
        r.name_before
        for r in sql(
            "select name_before from agent_changes where target_id = :i order by created_at",
            i=item["id"],
        )
    ]
    assert kept == ["T0"] + [f"T{n}" for n in range(3, 22)]
    assert sql("select count(*) from agent_changes where target_id = :i", i=other["id"]).scalar()
    oldest = next(c for c in changes(ada) if c["name_before"] == "T0")
    r = ada.post(f"/api/agent-changes/{oldest['id']}/undo", params={"force": "true"})
    assert r.status_code == 200 and ada.get(f"/api/items/{item['id']}").json()["title"] == "T0"


def test_a_copy_too_large_to_keep_is_not_promised(ada, client, monkeypatch):
    from app.features.agents import changes as kept

    ws = ada.personal
    item = ada.post(f"/api/workspaces/{ws}/items", json=song()).json()
    made = ada.post(f"/api/workspaces/{ws}/sets", json={"title": "Sunday", "entries": []}).json()
    agent = agent_for(ada, client)
    monkeypatch.setattr(kept, "MAX_BEFORE_BYTES", 10)
    for said in (
        agent.call("update_item", id=item["id"], version=1, title="Changed"),
        agent.call("update_set", id=made["id"], version=1, title="Changed"),
    ):
        text_said = said["content"][0]["text"]
        assert said["isError"] is False and "too large to keep" in text_said
        assert "cannot undo" in text_said and "kept for 30 days" not in text_said
    assert ada.get(f"/api/items/{item['id']}").json()["title"] == "Changed"
    assert changes(ada) == []

    monkeypatch.setattr(kept, "MAX_BEFORE_BYTES", 2 * 1024 * 1024)
    said = agent.call("update_item", id=item["id"], version=2, title="Again")
    assert "kept for 30 days" in said["content"][0]["text"] and len(changes(ada)) == 1


def test_a_key_cannot_be_made_while_its_person_is_being_demoted(ada, ben, client):
    import threading
    import uuid

    from fastapi import HTTPException
    from sqlalchemy.orm import Session

    from app.features.agents import keys
    from app.features.workspaces.models import User

    g = group_with(ada, ben, "admin")
    outcome = {}

    def make():
        with Session(get_engine()) as db:
            try:
                keys.make(db, db.get(User, uuid.UUID(ben.id)), uuid.UUID(g), "Racing")
                outcome["made"] = True
            except HTTPException as exc:
                outcome["refused"] = exc.status_code

    with Session(get_engine()) as demoting:
        demoting.execute(
            text("update memberships set role = 'member' where user_id = :u and workspace_id = :w"),
            {"u": ben.id, "w": g},
        )
        racing = threading.Thread(target=make)
        racing.start()
        racing.join(0.5)
        assert racing.is_alive() and outcome == {}
        keys.switch_off_all(demoting, uuid.UUID(g), uuid.UUID(ben.id))
        demoting.commit()
    racing.join(10)
    assert outcome == {"refused": 403}
    assert sql("select count(*) from agent_keys").scalar() == 0
    ada.patch(f"/api/workspaces/{g}/members/{ben.id}", json={"role": "admin"})
    assert ben.get("/api/agent-keys").json() == []
    assert make_key(ben, g).status_code == 201


def _at_once(monkeypatch, module, name, *sends):
    import threading

    gate = threading.Barrier(len(sends))
    real = getattr(module, name)

    def held(*args, **kwargs):
        try:
            gate.wait(1)
        except threading.BrokenBarrierError:
            pass
        return real(*args, **kwargs)

    monkeypatch.setattr(module, name, held)
    answers = [None] * len(sends)

    def run(n):
        answers[n] = sends[n]()

    threads = [threading.Thread(target=run, args=(n,)) for n in range(len(sends))]
    for t in threads:
        t.start()
    for t in threads:
        t.join(20)
    monkeypatch.setattr(module, name, real)
    return answers


def _lyrics(line):
    return {"slides": [{"id": "s1", "kind": "lyric", "lines": [line], "section": "Verse 1"}]}


def test_two_saves_of_one_version_at_once_keep_exactly_one(ada, client, monkeypatch):
    from app.features.items import service as items_service
    from app.features.media import service as media

    made = ada.post(f"/api/workspaces/{ada.personal}/items", json=song()).json()

    def app_save(line):
        body = {"title": line, "content": _lyrics(line), "version": 1}
        return lambda: ada.put(f"/api/items/{made['id']}", json=body)

    first, second = _at_once(monkeypatch, media, "adopt", app_save("A"), app_save("B"))
    assert sorted([first.status_code, second.status_code]) == [200, 409]
    winner = first if first.status_code == 200 else second
    kept = ada.get(f"/api/items/{made['id']}").json()
    assert kept["version"] == 2 and kept["title"] == winner.json()["title"]
    loser = second if winner is first else first
    assert loser.json()["detail"]["message"].startswith("Someone else saved this item")

    one, two = agent_for(ada, client), agent_for(ada, client)

    def agent_save(agent, line):
        return lambda: agent.call(
            "update_item", id=made["id"], version=2, title=line, content=_lyrics(line)
        )

    answers = _at_once(
        monkeypatch, items_service.media, "adopt", agent_save(one, "C"), agent_save(two, "D")
    )
    assert sorted(a["isError"] for a in answers) == [False, True]
    lost = next(a for a in answers if a["isError"])
    assert lost["structuredContent"]["error"]["kind"] == "conflict"
    won = next(a for a in answers if not a["isError"])
    kept = ada.get(f"/api/items/{made['id']}").json()
    assert kept["version"] == 3 and kept["title"] == won["structuredContent"]["title"]
    assert [c["name_before"] for c in changes(ada)] == [winner.json()["title"]]


def test_two_set_saves_of_one_version_at_once_keep_exactly_one(ada, client, monkeypatch):
    from app.features.sets import service as sets_service

    item = ada.post(f"/api/workspaces/{ada.personal}/items", json=song()).json()
    made = ada.post(
        f"/api/workspaces/{ada.personal}/sets", json={"title": "Sunday", "entries": []}
    ).json()

    def app_save(title):
        body = {"title": title, "entries": [{"item_id": item["id"]}], "version": 1}
        return lambda: ada.put(f"/api/sets/{made['id']}", json=body)

    first, second = _at_once(
        monkeypatch, sets_service, "_write_entries", app_save("A"), app_save("B")
    )
    assert sorted([first.status_code, second.status_code]) == [200, 409]
    kept = ada.get(f"/api/sets/{made['id']}").json()
    assert kept["version"] == 2 and len(kept["entries"]) == 1

    one, two = agent_for(ada, client), agent_for(ada, client)

    def agent_save(agent, title):
        return lambda: agent.call(
            "update_set", id=made["id"], version=2, title=title, items=[{"item_id": item["id"]}]
        )

    answers = _at_once(
        monkeypatch, sets_service, "_write_entries", agent_save(one, "C"), agent_save(two, "D")
    )
    assert sorted(a["isError"] for a in answers) == [False, True]
    lost = next(a for a in answers if a["isError"])
    assert lost["structuredContent"]["error"]["kind"] == "conflict", lost
    won = next(a for a in answers if not a["isError"])
    kept = ada.get(f"/api/sets/{made['id']}").json()
    assert kept["version"] == 3 and kept["title"] == won["structuredContent"]["title"]
    assert len(kept["entries"]) == 1
    assert len(changes(ada)) == 1


def test_what_an_agent_made_or_deleted_is_listed_and_a_deletion_can_be_restored(ada, client):
    agent = agent_for(ada, client)
    made = agent.ok("create_item", kind="song", title="New", content=song()["content"])
    listed = agent.ok("create_set", title="S", items=[{"item_id": made["id"]}])
    creation = changes(ada)[1]
    assert (creation["action"], creation["target_state"]) == ("made", "present")
    refused = ada.post(f"/api/agent-changes/{creation['id']}/undo")
    assert refused.status_code == 400 and "nothing to undo" in refused.text

    agent.ok("delete_item", id=made["id"])
    agent.ok("delete_set", id=listed["id"])
    gone_set, gone_item = changes(ada)[:2]
    assert (gone_item["action"], gone_item["target_state"]) == ("deleted", "deleted")
    restored = ada.post(f"/api/agent-changes/{gone_item['id']}/undo")
    assert restored.status_code == 200, restored.text
    assert restored.json()["undone_at"] and restored.json()["target_state"] == "present"
    assert ada.get(f"/api/items/{made['id']}").status_code == 200
    again = ada.post(f"/api/agent-changes/{gone_item['id']}/undo")
    assert again.status_code == 400

    ada.post(f"/api/sets/{listed['id']}/restore")
    twice = ada.post(f"/api/agent-changes/{gone_set['id']}/undo")
    assert twice.status_code == 400 and "already been restored" in twice.text


def test_many_changes_do_not_push_out_what_an_agent_made(ada, client):
    from app.features.agents import changes as agent_changes

    agent = agent_for(ada, client)
    made = agent.ok("create_item", kind="song", title="V0", content=song()["content"])
    for n in range(1, agent_changes.KEEP_PER_TARGET + 5):
        agent.ok("update_item", id=made["id"], version=n, title=f"V{n}")
    kept = changes(ada)
    assert [c["action"] for c in kept].count("changed") == agent_changes.KEEP_PER_TARGET
    assert [c["action"] for c in kept].count("made") == 1
    first = sql(
        "select name_before from agent_changes where action = 'changed' order by created_at"
    ).first()
    assert first.name_before == "V0"
