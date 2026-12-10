import uuid

import pytest
from conftest import Person, song
from sqlalchemy import text
from test_other import PNG

from app.adapters import get_signin, get_storage
from app.adapters.signin.base import SignInUnavailable
from app.adapters.signin.local import person_id
from app.db import get_engine
from app.features.media import links

DELETED = {"message": "This account was deleted.", "code": "account_deleted"}


def count(table: str) -> int:
    with get_engine().connect() as conn:
        return conn.execute(text(f"select count(*) from {table}")).scalar()


def feedback_rows() -> list[tuple]:
    with get_engine().connect() as conn:
        rows = conn.execute(text("select user_id, message, device from feedback order by message"))
        return [tuple(r) for r in rows]


@pytest.fixture
def provider_calls(monkeypatch):
    signin = get_signin()
    calls: list[tuple[str, uuid.UUID]] = []
    exists, remove = signin.exists, signin.remove

    def counted_exists(person):
        calls.append(("exists", person))
        return exists(person)

    def counted_remove(person):
        calls.append(("remove", person))
        remove(person)

    monkeypatch.setattr(signin, "exists", counted_exists)
    monkeypatch.setattr(signin, "remove", counted_remove)
    return calls


def test_deleting_an_account_removes_the_sign_in(ada, provider_calls):
    assert get_signin().exists(uuid.UUID(ada.id))
    provider_calls.clear()
    assert ada.delete("/api/me").status_code == 204
    assert provider_calls == [("remove", uuid.UUID(ada.id))]
    assert not get_signin().exists(uuid.UUID(ada.id))


def test_a_token_from_a_deleted_account_cannot_make_it_again(ada):
    ada.post(f"/api/workspaces/{ada.personal}/items", json={"kind": "song", "title": "x"})
    assert ada.delete("/api/me").status_code == 204
    for call in (
        lambda: ada.get("/api/me"),
        lambda: ada.post("/api/workspaces", json={"name": "Band"}),
        lambda: ada.post("/api/feedback", json={"message": "hi", "category": "Encouragement"}),
        lambda: ada.delete("/api/me"),
    ):
        r = call()
        assert r.status_code == 401 and r.json()["detail"] == DELETED
    assert (count("users"), count("workspaces"), count("memberships")) == (0, 0, 0)


def test_only_the_deleted_account_is_refused(ada, ben):
    assert ada.delete("/api/me").status_code == 204
    assert ada.get("/api/me").status_code == 401
    assert ben.get("/api/me").status_code == 200
    assert count("users") == 1


def test_signing_in_again_after_deleting_starts_an_empty_account(ada, client):
    ada.post(f"/api/workspaces/{ada.personal}/items", json={"kind": "song", "title": "x"})
    assert ada.delete("/api/me").status_code == 204
    back = Person(client, "ada@example.test")
    me = back.get("/api/me").json()
    assert [w["kind"] for w in me["workspaces"]] == ["personal"]
    assert back.personal != ada.personal
    assert back.get(f"/api/workspaces/{back.personal}/items").json() == []


def test_first_sign_in_asks_the_provider_once_and_later_requests_never(client, provider_calls):
    token = get_signin().issue("new@example.test", "New")
    headers = {"Authorization": f"Bearer {token}"}
    assert provider_calls == []
    me = client.get("/api/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["user"]["email"] == "new@example.test"
    assert [w["kind"] for w in me.json()["workspaces"]] == ["personal"]
    assert provider_calls == [("exists", person_id("new@example.test"))]
    assert client.get("/api/me", headers=headers).status_code == 200
    assert client.post("/api/workspaces", json={"name": "Band"}, headers=headers).status_code == 201
    assert provider_calls == [("exists", person_id("new@example.test"))]


def test_first_sign_in_fails_closed_when_the_provider_cannot_be_reached(client, monkeypatch):
    signin = get_signin()
    token = signin.issue("new@example.test", "New")
    headers = {"Authorization": f"Bearer {token}"}

    def down(person):
        raise SignInUnavailable("down")

    monkeypatch.setattr(signin, "exists", down)
    r = client.get("/api/me", headers=headers)
    assert r.status_code == 503
    assert r.json()["detail"] == "We could not check your sign-in just now. Try again in a moment."
    assert (count("users"), count("workspaces")) == (0, 0)
    monkeypatch.undo()
    assert client.get("/api/me", headers=headers).status_code == 200


def test_a_person_with_an_account_is_not_stopped_by_an_unreachable_provider(ada, monkeypatch):
    def down(person):
        raise SignInUnavailable("down")

    monkeypatch.setattr(get_signin(), "exists", down)
    assert ada.get("/api/me").status_code == 200


def test_account_is_kept_when_the_sign_in_cannot_be_removed(ada, monkeypatch, caplog):
    item = ada.post(f"/api/workspaces/{ada.personal}/items", json={"kind": "song", "title": "x"})
    signin = get_signin()

    def down(person):
        raise SignInUnavailable("down")

    monkeypatch.setattr(signin, "remove", down)
    r = ada.delete("/api/me")
    assert r.status_code == 503
    assert r.json()["detail"] == (
        "We could not delete your account just now. Nothing was removed. Try again."
    )
    assert "Could not remove the sign-in" in caplog.text
    assert (count("users"), count("workspaces"), count("items")) == (1, 1, 1)
    assert ada.get(f"/api/items/{item.json()['id']}").status_code == 200
    monkeypatch.undo()
    assert ada.delete("/api/me").status_code == 204
    assert ada.get("/api/me").json()["detail"] == DELETED
    assert (count("users"), count("workspaces"), count("items")) == (0, 0, 0)


def test_a_group_owner_with_members_keeps_the_sign_in(ada, ben, provider_calls):
    g = ada.post("/api/workspaces", json={"name": "Band"}).json()
    code = ada.post(f"/api/workspaces/{g['id']}/invitations", json={}).json()["code"]
    ben.post(f"/api/invitations/{code}/accept")
    provider_calls.clear()
    assert ada.delete("/api/me").status_code == 400
    assert provider_calls == []
    assert ada.get("/api/me").status_code == 200


def test_viewers_are_not_asked_about_at_the_provider(ada, client, monkeypatch):
    item = ada.post(f"/api/workspaces/{ada.personal}/items", json={"kind": "song", "title": "x"})
    s = ada.post(
        f"/api/workspaces/{ada.personal}/sets",
        json={"title": "Sunday", "entries": [{"item_id": item.json()["id"]}]},
    ).json()
    live = ada.post(f"/api/sets/{s['id']}/live").json()
    signin = get_signin()
    viewer = signin.issue("screen@example.test", "")
    signin.remove(person_id("screen@example.test"))

    def never(person):
        raise AssertionError("a viewer must not be looked up at the provider")

    monkeypatch.setattr(signin, "exists", never)
    r = client.post(
        "/api/live/listen",
        json={"topic": f"screen-{live['projection_code']}"},
        headers={"Authorization": f"Bearer {viewer}"},
    )
    assert r.status_code == 204
    assert count("users") == 1


def test_feedback_stays_without_its_sender_when_the_account_is_deleted(ada, ben):
    ada.post(
        "/api/feedback",
        json={"message": "from ada", "category": "Bug Fix", "device": "Computer, macOS, Edge"},
    )
    ben.post("/api/feedback", json={"message": "from ben", "category": "Encouragement"})
    assert ada.delete("/api/me").status_code == 204
    assert feedback_rows() == [
        (None, "from ada", "Computer, macOS, Edge"),
        (uuid.UUID(ben.id), "from ben", ""),
    ]


def test_a_person_can_withdraw_the_feedback_they_sent(ada, ben, client):
    for person, message in ((ada, "one"), (ada, "two"), (ben, "from ben")):
        person.post("/api/feedback", json={"message": message, "category": "Encouragement"})
    assert client.delete("/api/feedback").status_code == 401
    assert count("feedback") == 3
    assert ada.delete("/api/feedback").status_code == 204
    assert feedback_rows() == [(uuid.UUID(ben.id), "from ben", "")]
    assert ada.delete("/api/feedback").status_code == 204
    assert ada.delete("/api/me").status_code == 204
    assert feedback_rows() == [(uuid.UUID(ben.id), "from ben", "")]


def upload(person, ws, data=PNG):
    r = person.post(f"/api/workspaces/{ws}/media", files={"file": ("a.png", data, "image/png")})
    assert r.status_code == 201
    return r.json()


def stored(file) -> bool:
    return get_storage().read(links.key_of(file["url"])) is not None


def test_stored_files_go_with_the_account(ada, ben, client):
    kept = upload(ben, ben.personal)
    live = upload(ada, ada.personal)
    binned = upload(ada, ada.personal, PNG + b"binned")
    ada.post(f"/api/workspaces/{ada.personal}/media/delete", json={"url": binned["url"]})
    assert stored(live) and stored(binned) and client.get(live["url"]).status_code == 200
    assert ada.delete("/api/me").status_code == 204
    assert not stored(live) and not stored(binned)
    assert client.get(live["url"]).status_code == 404
    folder = get_storage().root / ada.personal
    assert [p.name for p in folder.iterdir()] == []
    assert stored(kept) and client.get(kept["url"]).content == PNG
    assert count("media_files") == 1


def test_a_sole_owners_group_files_go_and_a_handed_over_groups_files_stay(ada, ben, client):
    solo = ada.post("/api/workspaces", json={"name": "Solo"}).json()
    band = ada.post("/api/workspaces", json={"name": "Band"}).json()
    code = ada.post(f"/api/workspaces/{band['id']}/invitations", json={}).json()["code"]
    ben.post(f"/api/invitations/{code}/accept")
    in_solo = upload(ada, solo["id"])
    in_band = upload(ada, band["id"])
    ada.post(f"/api/workspaces/{band['id']}/transfer", json={"user_id": ben.id})
    assert ada.delete("/api/me").status_code == 204
    assert not stored(in_solo) and client.get(in_solo["url"]).status_code == 404
    assert stored(in_band) and client.get(in_band["url"]).content == PNG


def test_a_copy_in_a_surviving_group_keeps_its_own_file(ada, ben, client):
    file = upload(ada, ada.personal)
    item = ada.post(
        f"/api/workspaces/{ada.personal}/items",
        json={
            "kind": "media",
            "title": "Welcome",
            "content": {"slides": [{"id": "p1", "kind": "image", "imageUrl": file["url"]}]},
        },
    ).json()
    band = ada.post("/api/workspaces", json={"name": "Band"}).json()
    code = ada.post(f"/api/workspaces/{band['id']}/invitations", json={}).json()["code"]
    ben.post(f"/api/invitations/{code}/accept")
    copy = ada.post(f"/api/items/{item['id']}/copy", json={"workspace_id": band["id"]}).json()
    ada.post(f"/api/workspaces/{band['id']}/transfer", json={"user_id": ben.id})
    assert ada.delete("/api/me").status_code == 204
    assert not stored(file)
    shown = ben.get(f"/api/items/{copy['id']}").json()["content"]["slides"][0]["imageUrl"]
    assert client.get(shown).content == PNG


def test_stored_files_stay_when_the_delete_is_rolled_back(ada, client, monkeypatch):
    file = upload(ada, ada.personal)

    def down(person):
        raise SignInUnavailable("down")

    monkeypatch.setattr(get_signin(), "remove", down)
    assert ada.delete("/api/me").status_code == 503
    assert stored(file) and client.get(file["url"]).content == PNG
    assert count("media_files") == 1


def test_stored_files_stay_while_a_group_owner_is_refused(ada, ben, client):
    band = ada.post("/api/workspaces", json={"name": "Band"}).json()
    code = ada.post(f"/api/workspaces/{band['id']}/invitations", json={}).json()["code"]
    ben.post(f"/api/invitations/{code}/accept")
    file = upload(ada, ada.personal)
    assert ada.delete("/api/me").status_code == 400
    assert stored(file) and client.get(file["url"]).content == PNG


def test_files_storage_could_not_remove_are_logged_and_the_delete_succeeds(
    ada, monkeypatch, caplog
):
    first = links.key_of(upload(ada, ada.personal)["url"])
    second = links.key_of(upload(ada, ada.personal, PNG + b"2")["url"])
    asked = []

    def some_fail(keys):
        asked.extend(keys)
        return [second]

    monkeypatch.setattr(get_storage(), "delete_many", some_fail)
    assert ada.delete("/api/me").status_code == 204
    assert sorted(asked) == sorted([first, second])
    assert f"Could not remove the stored file {second}" in caplog.text
    assert f"Could not remove the stored file {first}" not in caplog.text
    assert ada.get("/api/me").json()["detail"] == DELETED
    assert (count("users"), count("media_files")) == (0, 0)


def test_a_storage_error_does_not_fail_the_delete(ada, monkeypatch, caplog):
    key = links.key_of(upload(ada, ada.personal)["url"])

    def boom(keys):
        raise RuntimeError("storage is down")

    monkeypatch.setattr(get_storage(), "delete_many", boom)
    assert ada.delete("/api/me").status_code == 204
    assert f"Could not remove the stored file {key}" in caplog.text
    assert PNG.hex() not in caplog.text
    assert ada.get("/api/me").json()["detail"] == DELETED
    assert count("users") == 0


def test_a_file_a_surviving_row_still_names_is_not_removed(ben):
    from app.db import get_db
    from app.features.media import service as media

    kept = upload(ben, ben.personal)
    key = links.key_of(kept["url"])
    db = next(get_db())
    try:
        media.remove_stored(db, [key])
    finally:
        db.close()
    assert stored(kept)


def _delete_account_of(person) -> None:
    from app.db import get_db
    from app.features.workspaces import service as workspaces
    from app.features.workspaces.models import User

    db = next(get_db())
    try:
        workspaces.delete_account(db, db.get(User, uuid.UUID(person.id)))
    finally:
        db.close()


def test_a_file_stored_while_its_account_is_deleted_is_removed(ada, monkeypatch):
    storage = get_storage()
    put = storage.put
    stored_keys = []

    def put_then_delete_account(key, data, content_type):
        put(key, data, content_type)
        stored_keys.append(key)
        _delete_account_of(ada)

    monkeypatch.setattr(storage, "put", put_then_delete_account)
    r = ada.post(
        f"/api/workspaces/{ada.personal}/media", files={"file": ("a.png", PNG, "image/png")}
    )
    assert r.status_code == 404
    assert len(stored_keys) == 1 and storage.read(stored_keys[0]) is None
    assert (count("users"), count("workspaces"), count("media_files")) == (0, 0, 0)


def test_a_file_whose_row_lands_while_its_account_is_deleted_is_removed(ada, monkeypatch):
    import threading

    from app.features.media import service as media

    collect = media.stored_keys
    results = []

    def collect_then_upload(db, ids):
        keys = collect(db, ids)
        thread = threading.Thread(
            target=lambda: results.append(
                ada.post(
                    f"/api/workspaces/{ada.personal}/media",
                    files={"file": ("a.png", PNG, "image/png")},
                )
            )
        )
        thread.start()
        thread.join(timeout=1.5)
        results.append(thread)
        return keys

    monkeypatch.setattr(media, "stored_keys", collect_then_upload)
    assert ada.delete("/api/me").status_code == 204
    thread = next(r for r in results if isinstance(r, threading.Thread))
    thread.join(timeout=10)
    response = next(r for r in results if not isinstance(r, threading.Thread))
    folder = get_storage().root / ada.personal
    assert not folder.exists() or [p.name for p in folder.iterdir()] == []
    assert count("media_files") == 0
    assert response.status_code in (401, 404)


def test_deleting_an_account_deletes_each_row_once(ada, ben):
    import warnings

    from sqlalchemy.exc import SAWarning

    band = ada.post("/api/workspaces", json={"name": "Band"}).json()
    ada.post(f"/api/workspaces/{band['id']}/items", json=song())
    ada.post(f"/api/workspaces/{ada.personal}/items", json=song())
    upload(ada, ada.personal)
    with warnings.catch_warnings():
        warnings.simplefilter("error", SAWarning)
        _delete_account_of(ada)
    assert (count("users"), count("workspaces"), count("items")) == (1, 1, 0)
