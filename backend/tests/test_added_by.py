import pytest
from conftest import Person, song


@pytest.fixture
def group(ada, ben):
    g = ada.post("/api/workspaces", json={"name": "Church"}).json()
    code = ada.post(f"/api/workspaces/{g['id']}/invitations", json={}).json()["code"]
    assert ben.post(f"/api/invitations/{code}/accept").status_code == 200
    return g["id"]


def test_every_member_sees_who_added_an_item(ada, ben, group):
    item = ada.post(f"/api/workspaces/{group}/items", json=song()).json()
    assert item["created_by"] == ada.id and item["added_by"] == "ada"
    seen_by_ben = ben.get(f"/api/workspaces/{group}/items").json()
    assert [(i["title"], i["added_by"]) for i in seen_by_ben] == [("Amazing Grace", "ada")]
    assert ben.get(f"/api/items/{item['id']}").json()["added_by"] == "ada"


def test_editing_an_item_does_not_change_who_added_it(ada, ben, group):
    item = ada.post(f"/api/workspaces/{group}/items", json=song()).json()
    saved = ben.put(
        f"/api/items/{item['id']}",
        json={"title": "Amazing Grace", "content": item["content"], "version": item["version"]},
    ).json()
    assert saved["created_by"] == ada.id and saved["added_by"] == "ada"


def test_every_member_sees_who_added_a_set(ada, ben, group):
    item = ada.post(f"/api/workspaces/{group}/items", json=song()).json()
    made = ben.post(
        f"/api/workspaces/{group}/sets",
        json={"title": "Sunday", "entries": [{"item_id": item["id"]}]},
    ).json()
    assert made["created_by"] == ben.id and made["added_by"] == "ben"
    listed = ada.get(f"/api/workspaces/{group}/sets").json()
    assert [(s["title"], s["created_by"], s["added_by"]) for s in listed] == [
        ("Sunday", ben.id, "ben")
    ]
    detail = ada.get(f"/api/sets/{made['id']}").json()
    assert detail["added_by"] == "ben"
    assert detail["items"][0]["added_by"] == "ada"


def test_a_member_without_a_name_is_shown_by_email(client, ada, group):
    cy = Person(client, "cy@example.test", name="")
    code = ada.post(f"/api/workspaces/{group}/invitations", json={}).json()["code"]
    cy.post(f"/api/invitations/{code}/accept")
    item = cy.post(f"/api/workspaces/{group}/items", json=song()).json()
    assert item["added_by"] == "cy@example.test"
    cy.patch("/api/me", json={"display_name": "Cy Admin"})
    assert ada.get(f"/api/items/{item['id']}").json()["added_by"] == "Cy Admin"


def test_followers_and_screens_never_see_who_added_anything(ada, client):
    ada.patch("/api/me", json={"display_name": "Ada Operator"})
    ws = ada.personal
    item = ada.post(f"/api/workspaces/{ws}/items", json=song()).json()
    s = ada.post(
        f"/api/workspaces/{ws}/sets", json={"title": "Sunday", "entries": [{"item_id": item["id"]}]}
    ).json()
    code = ada.put(f"/api/sets/{s['id']}/link").json()["code"]
    live = ada.post(f"/api/sets/{s['id']}/live").json()
    for url in (f"/api/public/follow/{code}", f"/api/public/screens/{live['screen_code']}"):
        body = client.get(url).text
        assert "ada@example.test" not in body and "Ada Operator" not in body
        assert "added_by" not in body and "created_by" not in body
