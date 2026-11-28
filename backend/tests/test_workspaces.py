def test_me_creates_person_and_personal_workspace(ada):
    me = ada.get("/api/me").json()
    assert me["user"]["email"] == "ada@example.test"
    kinds = [w["kind"] for w in me["workspaces"]]
    assert kinds == ["personal"]
    assert me["workspaces"][0]["role"] == "owner"
    again = ada.get("/api/me").json()
    assert len(again["workspaces"]) == 1


def test_requires_sign_in(client):
    assert client.get("/api/me").status_code == 401
    assert client.get("/api/me", headers={"Authorization": "Bearer junk"}).status_code == 401


def test_group_roles_and_settings(ada, ben):
    g = ada.post("/api/workspaces", json={"name": "St Mary"}).json()
    assert g["role"] == "owner"
    assert ben.get(f"/api/workspaces/{g['id']}/members").status_code == 404
    inv = ada.post(f"/api/workspaces/{g['id']}/invitations", json={"role": "member"}).json()
    assert inv["url"].endswith(f"/join/{inv['code']}")
    preview = ben.get(f"/api/invitations/{inv['code']}").json()
    assert preview["workspace_name"] == "St Mary" and not preview["already_member"]
    assert ben.post(f"/api/invitations/{inv['code']}/accept").status_code == 200
    assert ben.post(f"/api/invitations/{inv['code']}/accept").status_code == 404
    members = ada.get(f"/api/workspaces/{g['id']}/members").json()
    assert {m["role"] for m in members} == {"owner", "member"}

    r = ben.patch(f"/api/workspaces/{g['id']}/settings", json={"settings": {"language": "ja"}})
    assert r.status_code == 403
    r = ada.patch(f"/api/workspaces/{g['id']}/settings", json={"settings": {"language": "ja"}})
    assert r.json()["settings"]["language"] == "ja"
    r = ada.patch(f"/api/workspaces/{g['id']}/settings", json={"settings": {"nope": 1}})
    assert r.status_code == 400

    assert ben.post(f"/api/workspaces/{g['id']}/invitations", json={}).status_code == 403
    ada.patch(f"/api/workspaces/{g['id']}/members/{ben.id}", json={"role": "admin"})
    assert ben.post(f"/api/workspaces/{g['id']}/invitations", json={}).status_code == 201
    assert (
        ben.post(f"/api/workspaces/{g['id']}/invitations", json={"role": "admin"}).status_code
        == 403
    )


def test_owner_cannot_leave_but_can_transfer(ada, ben):
    g = ada.post("/api/workspaces", json={"name": "Band"}).json()
    code = ada.post(f"/api/workspaces/{g['id']}/invitations", json={}).json()["code"]
    ben.post(f"/api/invitations/{code}/accept")
    assert ada.delete(f"/api/workspaces/{g['id']}/members/{ada.id}").status_code == 400
    r = ada.post(f"/api/workspaces/{g['id']}/transfer", json={"user_id": ben.id})
    roles = {m["email"]: m["role"] for m in r.json()}
    assert roles == {"ada@example.test": "admin", "ben@example.test": "owner"}
    assert ada.delete(f"/api/workspaces/{g['id']}/members/{ada.id}").status_code == 204
    assert ada.get(f"/api/workspaces/{g['id']}/members").status_code == 404


def test_only_owner_deletes_group(ada, ben):
    g = ada.post("/api/workspaces", json={"name": "Band"}).json()
    code = ada.post(f"/api/workspaces/{g['id']}/invitations", json={}).json()["code"]
    ben.post(f"/api/invitations/{code}/accept")
    assert ben.delete(f"/api/workspaces/{g['id']}").status_code == 403
    assert ada.delete(f"/api/workspaces/{g['id']}").status_code == 204
    assert all(w["id"] != g["id"] for w in ben.get("/api/me").json()["workspaces"])
    assert ada.delete(f"/api/workspaces/{ada.personal}").status_code == 400


def test_revoked_invitation(ada, ben):
    g = ada.post("/api/workspaces", json={"name": "Band"}).json()
    inv = ada.post(f"/api/workspaces/{g['id']}/invitations", json={}).json()
    assert len(ada.get(f"/api/workspaces/{g['id']}/invitations").json()) == 1
    ada.delete(f"/api/workspaces/{g['id']}/invitations/{inv['id']}")
    assert ben.post(f"/api/invitations/{inv['code']}/accept").status_code == 404


def test_delete_account(ada, ben, client):
    g = ada.post("/api/workspaces", json={"name": "Band"}).json()
    solo = ada.post("/api/workspaces", json={"name": "Solo"}).json()
    code = ada.post(f"/api/workspaces/{g['id']}/invitations", json={}).json()["code"]
    ben.post(f"/api/invitations/{code}/accept")
    ada.post(f"/api/workspaces/{ada.personal}/items", json={"kind": "song", "title": "x"})
    r = ada.delete("/api/me")
    assert r.status_code == 400 and "Band" in r.json()["detail"]
    ada.post(f"/api/workspaces/{g['id']}/transfer", json={"user_id": ben.id})
    assert ada.delete("/api/me").status_code == 204
    assert ben.get(f"/api/workspaces/{g['id']}/members").json()[0]["email"] == "ben@example.test"
    from sqlalchemy import text

    from app.db import get_engine

    with get_engine().connect() as conn:
        assert conn.execute(text("select count(*) from items")).scalar() == 0
        assert (
            conn.execute(
                text("select count(*) from workspaces where id = :i"), {"i": solo["id"]}
            ).scalar()
            == 0
        )
