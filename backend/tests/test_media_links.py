import time
from urllib.parse import parse_qs, urlsplit

from sqlalchemy import delete
from test_other import PNG

from app.db import get_engine
from app.features.media import links
from app.features.media.models import MediaFile


def upload(person, ws, data=PNG):
    r = person.post(f"/api/workspaces/{ws}/media", files={"file": ("a.png", data, "image/png")})
    assert r.status_code == 201
    return r.json()


def picture_item(url):
    return {
        "kind": "media",
        "title": "Welcome",
        "content": {"slides": [{"id": "p1", "kind": "image", "imageUrl": url}]},
    }


def image_url(item):
    return item["content"]["slides"][0]["imageUrl"]


def stored_url(item_id):
    from sqlalchemy import text

    from app.db import get_engine

    with get_engine().connect() as conn:
        content = conn.execute(
            text("select content from items where id = :id"), {"id": item_id}
        ).scalar_one()
    return content["slides"][0]["imageUrl"]


def test_upload_gives_a_signed_link_that_serves(ada, client):
    file = upload(ada, ada.personal)
    parts = urlsplit(file["url"])
    assert parts.path.startswith(links.PREFIX)
    query = parse_qs(parts.query)
    assert int(query["e"][0]) - time.time() > 12 * 3600 - 60
    served = client.get(file["url"])
    assert served.status_code == 200 and served.content == PNG


def test_unsigned_tampered_and_expired_links_are_refused(ada, client):
    file = upload(ada, ada.personal)
    key = links.key_of(file["url"])
    assert client.get(links.PREFIX + key).status_code == 404
    assert client.get(file["url"].replace("s=", "s=x")).status_code == 404
    old = links.sign(key, now=time.time() - 30 * 3600)
    assert client.get(old).status_code == 404
    other = links.sign(key.replace(".png", ".jpg"))
    assert client.get(other).status_code == 404


def test_links_are_stored_plain_and_signed_on_the_way_out(ada):
    file = upload(ada, ada.personal)
    item = ada.post(f"/api/workspaces/{ada.personal}/items", json=picture_item(file["url"])).json()
    assert stored_url(item["id"]) == links.PREFIX + links.key_of(file["url"])
    assert "s=" in image_url(item)
    listed = ada.get(f"/api/workspaces/{ada.personal}/items").json()
    assert image_url(listed[0]) == image_url(item)


def test_links_stay_the_same_within_a_window():
    key = "00000000-0000-0000-0000-000000000001/00000000-0000-0000-0000-000000000002.png"
    start = (int(time.time()) // links.WINDOW) * links.WINDOW
    assert links.sign(key, now=start + 1) == links.sign(key, now=start + links.WINDOW - 1)
    assert links.sign(key, now=start + 1) != links.sign(key, now=start + links.WINDOW + 1)


def test_another_workspaces_file_is_never_signed(ada, ben, client):
    file = upload(ada, ada.personal)
    item = ben.post(f"/api/workspaces/{ben.personal}/items", json=picture_item(file["url"])).json()
    url = image_url(item)
    assert "s=" not in url
    assert client.get(url).status_code == 404


def test_copying_to_a_group_copies_the_file(ada, client):
    file = upload(ada, ada.personal)
    item = ada.post(f"/api/workspaces/{ada.personal}/items", json=picture_item(file["url"])).json()
    g = ada.post("/api/workspaces", json={"name": "Band"}).json()
    copy = ada.post(f"/api/items/{item['id']}/copy", json={"workspace_id": g["id"]}).json()
    key = links.key_of(image_url(copy))
    assert str(links.workspace_of(key)) == g["id"]
    assert client.get(image_url(copy)).content == PNG
    assert ada.get(f"/api/workspaces/{g['id']}/media/usage").json()["used"] == len(PNG)


def test_screen_gets_signed_links_and_background(ada, client):
    file = upload(ada, ada.personal)
    item = ada.post(f"/api/workspaces/{ada.personal}/items", json=picture_item(file["url"])).json()
    bg = {"background": {"bg": "black", "bgDim": 40, "bgImage": file["url"]}}
    r = ada.patch(f"/api/workspaces/{ada.personal}/settings", json={"settings": bg})
    assert "s=" in r.json()["settings"]["background"]["bgImage"]
    s = ada.post(
        f"/api/workspaces/{ada.personal}/sets",
        json={"title": "Sunday", "entries": [{"item_id": item["id"]}]},
    ).json()
    code = ada.post(f"/api/sets/{s['id']}/live").json()["projection_code"]
    view = client.get(f"/api/public/screens/{code}").json()
    shown = image_url(view["set"]["items"][0])
    assert client.get(shown).content == PNG
    assert client.get(view["set"]["settings"]["background"]["bgImage"]).content == PNG


def test_delete_accepts_a_signed_link(ada):
    file = upload(ada, ada.personal)
    ada.post(f"/api/workspaces/{ada.personal}/media/delete", json={"url": file["url"]})
    assert ada.get(f"/api/workspaces/{ada.personal}/media/usage").json()["used"] == 0


def test_only_a_real_media_path_counts_as_one():
    ws = "00000000-0000-0000-0000-000000000001"
    file = "00000000-0000-0000-0000-000000000002"
    good = f"{ws}/{file}.png"
    assert links.key_of(links.PREFIX + good) == good
    assert links.key_of(f"https://ow.test{links.PREFIX}{good}?e=1&s=x") == good
    for bad in (
        f"{'-' * 36}/{file}.png",
        f"{ws}/{'-' * 36}.png",
        f"{ws.replace('-', 'a')}/{file}.png",
        f"{ws.upper().replace('0', 'A')}/{file}.png",
        f"{good}\n",
        f"x{good}",
    ):
        assert links.key_of(links.PREFIX + bad) is None, bad
        assert links.KEY.match(bad) is None, bad


def test_a_malformed_media_path_in_settings_cannot_break_me(ada, ben):
    from sqlalchemy import text

    from app.db import get_engine

    g = ada.post("/api/workspaces", json={"name": "Band"}).json()
    code = ada.post(f"/api/workspaces/{g['id']}/invitations", json={}).json()["code"]
    ben.post(f"/api/invitations/{code}/accept")
    file = "00000000-0000-0000-0000-000000000002"
    bad = f"{links.PREFIX}{'-' * 36}/{file}.png"
    r = ada.patch(
        f"/api/workspaces/{g['id']}/settings",
        json={"settings": {"background": {"imageUrl": bad}}},
    )
    assert r.status_code == 200 and r.json()["settings"]["background"]["imageUrl"] == bad
    for person in (ada, ben):
        me = person.get("/api/me")
        assert me.status_code == 200
        shown = next(w for w in me.json()["workspaces"] if w["id"] == g["id"])
        assert shown["settings"]["background"]["imageUrl"] == bad

    with get_engine().begin() as conn:
        conn.execute(
            text(
                "update workspaces set settings = jsonb_build_object('background', "
                "jsonb_build_object('imageUrl', cast(:bad as text))) where id = :id"
            ),
            {"bad": bad + "\n", "id": g["id"]},
        )
    assert ada.get("/api/me").status_code == 200 and ben.get("/api/me").status_code == 200
    item = picture_item(bad)
    made = ada.post(f"/api/workspaces/{g['id']}/items", json=item)
    assert made.status_code == 201 and image_url(made.json()) == bad
    assert ada.get(f"/api/workspaces/{g['id']}/items").status_code == 200


def test_a_link_stops_once_its_file_has_no_row(ada, client):
    file = upload(ada, ada.personal)
    assert client.get(file["url"]).status_code == 200
    with get_engine().begin() as conn:
        conn.execute(delete(MediaFile).where(MediaFile.storage_key == links.key_of(file["url"])))
    assert client.get(file["url"]).status_code == 404


def test_a_picture_is_kept_only_in_the_viewers_own_browser(ada, client):
    file = upload(ada, ada.personal)
    kept = client.get(file["url"]).headers["cache-control"]
    assert kept.startswith("private, max-age=") and "public" not in kept
