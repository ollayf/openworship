from sqlalchemy import text
from test_other import PNG

from app.adapters import get_storage
from app.db import get_engine
from app.features.media import links

CRON = {"Authorization": "Bearer test-cron"}
TABLES = ("items", "sets", "set_entries", "memberships", "invitations", "media_files")


def upload(person, ws, data=PNG):
    r = person.post(f"/api/workspaces/{ws}/media", files={"file": ("a.png", data, "image/png")})
    assert r.status_code == 201
    return r.json()


def stored(file) -> bool:
    return get_storage().read(links.key_of(file["url"])) is not None


def rows(table: str, ws: str) -> int:
    with get_engine().connect() as conn:
        column = "id" if table == "workspaces" else "workspace_id"
        return conn.execute(
            text(f"select count(*) from {table} where {column} = :w"), {"w": ws}
        ).scalar()


def deleted_days_ago(ws: str, days: int) -> None:
    with get_engine().begin() as conn:
        conn.execute(
            text(
                "update workspaces set deleted_at = now() - make_interval(days => :d) where id = :w"
            ),
            {"d": days, "w": ws},
        )


def group_with_content(person, name="Band"):
    g = person.post("/api/workspaces", json={"name": name}).json()
    file = upload(person, g["id"], PNG + name.encode())
    item = person.post(
        f"/api/workspaces/{g['id']}/items",
        json={
            "kind": "media",
            "title": "Welcome",
            "content": {"slides": [{"id": "p1", "kind": "image", "imageUrl": file["url"]}]},
        },
    ).json()
    person.post(
        f"/api/workspaces/{g['id']}/sets",
        json={"title": "Sunday", "entries": [{"item_id": item["id"]}]},
    )
    person.post(f"/api/workspaces/{g['id']}/invitations", json={})
    assert all(rows(table, g["id"]) == 1 for table in TABLES)
    return g, file


def purge(client):
    r = client.get("/api/maintenance/purge", headers=CRON)
    assert r.status_code == 200
    return r.json()


def test_a_group_deleted_for_longer_than_the_period_goes_with_its_files(ada, ben, client):
    g, file = group_with_content(ada)
    code = ada.post(f"/api/workspaces/{g['id']}/invitations", json={}).json()["code"]
    ben.post(f"/api/invitations/{code}/accept")
    assert ada.delete(f"/api/workspaces/{g['id']}").status_code == 204
    deleted_days_ago(g["id"], 31)
    assert purge(client)["groups"] == 1
    assert rows("workspaces", g["id"]) == 0
    assert all(rows(table, g["id"]) == 0 for table in TABLES)
    assert not stored(file) and client.get(file["url"]).status_code == 404
    assert [w["kind"] for w in ada.get("/api/me").json()["workspaces"]] == ["personal"]
    assert [w["kind"] for w in ben.get("/api/me").json()["workspaces"]] == ["personal"]
    assert purge(client)["groups"] == 0


def test_a_group_deleted_within_the_period_stays(ada, client):
    g, file = group_with_content(ada)
    assert ada.delete(f"/api/workspaces/{g['id']}").status_code == 204
    deleted_days_ago(g["id"], 29)
    assert purge(client)["groups"] == 0
    assert rows("workspaces", g["id"]) == 1
    assert all(rows(table, g["id"]) == 1 for table in TABLES)
    assert stored(file)


def test_a_live_group_and_a_personal_workspace_stay(ada, client):
    g, in_group = group_with_content(ada)
    in_personal = upload(ada, ada.personal)
    deleted_days_ago(ada.personal, 31)
    assert purge(client)["groups"] == 0
    assert rows("workspaces", g["id"]) == 1 and rows("workspaces", ada.personal) == 1
    assert all(rows(table, g["id"]) == 1 for table in TABLES)
    assert stored(in_group) and stored(in_personal)
    assert client.get(in_group["url"]).content == PNG + b"Band"


def test_only_the_old_group_goes(ada, client):
    old, old_file = group_with_content(ada, "Old")
    new, new_file = group_with_content(ada, "New")
    live, live_file = group_with_content(ada, "Live")
    for g in (old, new):
        ada.delete(f"/api/workspaces/{g['id']}")
    deleted_days_ago(old["id"], 31)
    assert purge(client)["groups"] == 1
    assert [rows("workspaces", g["id"]) for g in (old, new, live)] == [0, 1, 1]
    assert [stored(f) for f in (old_file, new_file, live_file)] == [False, True, True]


def test_a_storage_error_does_not_fail_the_purge(ada, client, monkeypatch, caplog):
    g, file = group_with_content(ada)
    ada.delete(f"/api/workspaces/{g['id']}")
    deleted_days_ago(g["id"], 31)

    def boom(keys):
        raise RuntimeError("storage is down")

    monkeypatch.setattr(get_storage(), "delete_many", boom)
    assert purge(client)["groups"] == 1
    assert rows("workspaces", g["id"]) == 0
    assert f"Could not remove the stored file {links.key_of(file['url'])}" in caplog.text


def test_files_storage_could_not_remove_are_logged_by_the_purge(ada, client, monkeypatch, caplog):
    g, file = group_with_content(ada)
    ada.delete(f"/api/workspaces/{g['id']}")
    deleted_days_ago(g["id"], 31)
    monkeypatch.setattr(get_storage(), "delete_many", lambda keys: list(keys))
    assert purge(client)["groups"] == 1
    assert f"Could not remove the stored file {links.key_of(file['url'])}" in caplog.text


def test_deleting_an_account_removes_its_deleted_group_nobody_else_can_reach(ada, ben, client):
    alone, alone_file = group_with_content(ada, "Alone")
    shared, shared_file = group_with_content(ada, "Shared")
    code = ada.post(f"/api/workspaces/{shared['id']}/invitations", json={}).json()["code"]
    ben.post(f"/api/invitations/{code}/accept")
    for g in (alone, shared):
        assert ada.delete(f"/api/workspaces/{g['id']}").status_code == 204
    assert ada.delete("/api/me").status_code == 204
    assert rows("workspaces", alone["id"]) == 0
    assert all(rows(table, alone["id"]) == 0 for table in TABLES)
    assert not stored(alone_file)
    assert rows("workspaces", shared["id"]) == 1 and stored(shared_file)
    deleted_days_ago(shared["id"], 31)
    assert purge(client)["groups"] == 1
    assert rows("workspaces", shared["id"]) == 0 and not stored(shared_file)
