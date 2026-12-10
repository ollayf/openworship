import uuid

from conftest import song


def test_create_list_search_save(ada):
    ws = ada.personal
    created = ada.post(f"/api/workspaces/{ws}/items", json=song()).json()
    assert created["version"] == 1 and created["content"]["format"] == 1
    ada.post(f"/api/workspaces/{ws}/items", json=song("How Great", ["Then sings my soul"]))
    assert len(ada.get(f"/api/workspaces/{ws}/items").json()) == 2
    found = ada.get(f"/api/workspaces/{ws}/items", params={"q": "sings"}).json()
    assert [i["title"] for i in found] == ["How Great"]
    found = ada.get(f"/api/workspaces/{ws}/items", params={"q": "amaz"}).json()
    assert [i["title"] for i in found] == ["Amazing Grace"]

    body = {"title": "Amazing Grace!", "content": created["content"], "version": 1}
    saved = ada.put(f"/api/items/{created['id']}", json=body).json()
    assert saved["version"] == 2 and saved["title"] == "Amazing Grace!"
    stale = ada.put(f"/api/items/{created['id']}", json=body)
    assert stale.status_code == 409
    assert stale.json()["detail"]["current"]["version"] == 2


def test_content_is_checked(ada):
    ws = ada.personal
    bad = song()
    bad["content"]["slides"][0]["bogus"] = 1
    assert ada.post(f"/api/workspaces/{ws}/items", json=bad).status_code == 400
    wrong_kind = song()
    wrong_kind["content"]["slides"][0]["kind"] = "image"
    r = ada.post(f"/api/workspaces/{ws}/items", json=wrong_kind)
    assert r.status_code == 400 and "image" in r.json()["detail"]
    bad_type = {"kind": "media", "title": "x", "content": {"autoAdvanceMs": -5}}
    assert ada.post(f"/api/workspaces/{ws}/items", json=bad_type).status_code == 400
    assert ada.post(f"/api/workspaces/{ws}/items", json={"kind": "mixed"}).status_code == 422


def test_an_old_chords_switch_is_accepted_and_not_kept(ada):
    body = song()
    body["content"]["chords"] = {"key": "G", "display": "letters", "hidden": True}
    made = ada.post(f"/api/workspaces/{ada.personal}/items", json=body)
    assert made.status_code == 201, made.text
    assert made.json()["content"]["chords"] == {"key": "G", "display": "letters"}
    stored = ada.get(f"/api/items/{made.json()['id']}").json()["content"]
    assert stored["chords"] == {"key": "G", "display": "letters"}


def test_other_people_cannot_see_items(ada, ben):
    item = ada.post(f"/api/workspaces/{ada.personal}/items", json=song()).json()
    assert ben.get(f"/api/items/{item['id']}").status_code == 404
    assert ben.get(f"/api/workspaces/{ada.personal}/items").status_code == 404
    assert ben.post(f"/api/workspaces/{ada.personal}/items", json=song()).status_code == 404


def test_delete_restore_and_trash(ada):
    item = ada.post(f"/api/workspaces/{ada.personal}/items", json=song()).json()
    assert ada.delete(f"/api/items/{item['id']}").status_code == 204
    assert ada.get(f"/api/items/{item['id']}").status_code == 404
    trash = ada.get(f"/api/workspaces/{ada.personal}/trash/items").json()
    assert [t["id"] for t in trash] == [item["id"]]
    restored = ada.post(f"/api/items/{item['id']}/restore").json()
    assert restored["deleted_at"] is None
    assert ada.get(f"/api/workspaces/{ada.personal}/trash/items").json() == []


def test_copy_between_workspaces(ada):
    item = ada.post(f"/api/workspaces/{ada.personal}/items", json=song()).json()
    g = ada.post("/api/workspaces", json={"name": "Band"}).json()
    copy = ada.post(f"/api/items/{item['id']}/copy", json={"workspace_id": g["id"]}).json()
    assert copy["workspace_id"] == g["id"] and copy["id"] != item["id"]
    assert copy["content"] == item["content"]


def test_client_chosen_id(ada):
    wanted = str(uuid.uuid4())
    body = {**song(), "id": wanted}
    assert ada.post(f"/api/workspaces/{ada.personal}/items", json=body).json()["id"] == wanted
    assert ada.post(f"/api/workspaces/{ada.personal}/items", json=body).status_code == 409


def test_all_kinds_accept_phyto_shapes(ada):
    ws = ada.personal
    docs = [
        {
            "kind": "song",
            "content": {
                "slides": [
                    {
                        "id": "a",
                        "kind": "lyric",
                        "lines": ["(G)Amazing", "グレース"],
                        "linesByLang": {"en": "Amazing", "ja": "グレース"},
                        "lineLangs": ["en", "ja"],
                        "roles": ["leader", None],
                        "roleAlign": "split",
                        "sectionStart": True,
                    }
                ],
                "chords": {"key": "G", "display": "letters"},
                "songLayout": "multilang",
                "langs": ["en", "ja"],
                "langLinesPer": 1,
                "customBreaks": True,
                "hiddenLangs": {
                    "kept": "en",
                    "langs": ["en", "ja"],
                    "rows": [
                        {"kind": "section", "text": "V1"},
                        {"kind": "break"},
                        {"kind": "line", "byLang": {"en": "x"}},
                    ],
                },
            },
        },
        {
            "kind": "scripture",
            "content": {
                "slides": [
                    {
                        "id": "b",
                        "kind": "scripture",
                        "lines": ["For God so loved"],
                        "reference": "John 3:16 NIV",
                        "linesByVersion": {"NIV": "For God so loved"},
                        "referencesByVersion": {"NIV": "John 3:16"},
                        "verses": "3:16",
                        "importIndex": 0,
                    }
                ],
                "versions": ["NIV"],
                "scriptureImports": ["John 3:16"],
                "versionRefs": True,
                "template": {"referencePosition": "below", "fontScale": 1.2},
            },
        },
        {
            "kind": "media",
            "content": {
                "slides": [
                    {"id": "c", "kind": "image", "imageUrl": "/x.png", "imageFit": "cover"},
                    {
                        "id": "d",
                        "kind": "video",
                        "videoSource": "youtube",
                        "youtubeId": "dQw4w9WgXcQ",
                        "autoplay": True,
                        "sectionAfter": "Part 2",
                    },
                ],
                "autoAdvanceMs": 5000,
                "loop": True,
                "dissolveMs": 300,
            },
        },
        {
            "kind": "message",
            "content": {
                "slides": [
                    {
                        "id": "e",
                        "kind": "point",
                        "pointType": "bullets",
                        "title": "Three things",
                        "lines": ["a", "b"],
                        "listStyle": "numbers",
                    },
                    {"id": "f", "kind": "point", "pointType": "quote", "attribution": "Paul"},
                ]
            },
        },
    ]
    for d in docs:
        r = ada.post(f"/api/workspaces/{ws}/items", json={"title": d["kind"], **d})
        assert r.status_code == 201, r.json()
        assert r.json()["content"]["slides"][0]["id"]
    song_doc = ada.get(f"/api/workspaces/{ws}/items", params={"q": "song"}).json()[0]
    assert song_doc["content"]["slides"][0]["roles"] == ["leader", None]


def test_since_returns_changes_and_deletions(ada):
    import time
    from datetime import UTC, datetime

    ws = ada.personal
    a = ada.post(f"/api/workspaces/{ws}/items", json=song("A")).json()
    time.sleep(0.01)
    mark = datetime.now(UTC).isoformat()
    time.sleep(0.01)
    b = ada.post(f"/api/workspaces/{ws}/items", json=song("B")).json()
    ada.delete(f"/api/items/{a['id']}")
    changed = ada.get(f"/api/workspaces/{ws}/items", params={"since": mark}).json()
    by_id = {i["id"]: i for i in changed}
    assert set(by_id) == {a["id"], b["id"]}
    assert by_id[a["id"]]["deleted_at"] is not None


def test_a_save_turns_scripture_into_a_message_and_back(ada):
    ws = ada.personal
    verse = {"id": "v1", "kind": "scripture", "lines": ["For God so loved the world"]}
    point = {"id": "p1", "kind": "point", "pointType": "statement", "lines": ["Love"]}
    item = ada.post(
        f"/api/workspaces/{ws}/items",
        json={"kind": "scripture", "title": "John 3:16", "content": {"slides": [verse]}},
    ).json()

    still = ada.put(
        f"/api/items/{item['id']}",
        json={"title": "John 3:16", "content": {"slides": [verse, point]}, "version": 1},
    )
    assert still.status_code == 400 and "point" in still.json()["detail"]

    body = {"title": "John 3:16", "content": {"slides": [verse, point]}, "version": 1}
    saved = ada.put(f"/api/items/{item['id']}", json={**body, "kind": "message"}).json()
    assert saved["kind"] == "message" and saved["content"]["slides"][1]["kind"] == "point"
    again = ada.get(f"/api/workspaces/{ws}/items").json()[0]
    assert again["kind"] == "message" and len(again["content"]["slides"]) == 2

    back = {"title": "John 3:16", "content": {"slides": [verse]}, "version": 2}
    plain = ada.put(f"/api/items/{item['id']}", json={**back, "kind": "scripture"}).json()
    assert plain["kind"] == "scripture" and plain["version"] == 3

    with_point = {"title": "x", "content": {"slides": [verse, point]}, "version": 3}
    r = ada.put(f"/api/items/{item['id']}", json={**with_point, "kind": "scripture"})
    assert r.status_code == 400 and "point" in r.json()["detail"]


def test_a_save_never_changes_a_song_or_media_kind(ada):
    ws = ada.personal
    created = ada.post(f"/api/workspaces/{ws}/items", json=song()).json()
    point = {"id": "p1", "kind": "point", "pointType": "statement", "lines": ["Love"]}
    body = {"title": "x", "content": {"slides": [point]}, "version": 1}
    for kind in ("message", "scripture", "media"):
        r = ada.put(f"/api/items/{created['id']}", json={**body, "kind": kind})
        assert r.status_code == 400
    plain = ada.put(f"/api/items/{created['id']}", json=body)
    assert plain.status_code == 400 and "point" in plain.json()["detail"]
    same = {**body, "kind": "song", "content": created["content"]}
    assert ada.put(f"/api/items/{created['id']}", json=same).json()["kind"] == "song"

    media = ada.post(
        f"/api/workspaces/{ws}/items", json={"kind": "media", "title": "m", "content": {}}
    ).json()
    r = ada.put(f"/api/items/{media['id']}", json={**body, "kind": "message"})
    assert r.status_code == 400
    assert ada.get(f"/api/workspaces/{ws}/items").json()[0]["kind"] == "media"


def test_numbers_that_are_not_finite_are_refused_naming_the_field(ada, client):
    ws = ada.personal
    made = ada.post(f"/api/workspaces/{ws}/items", json=song()).json()
    sent = {**ada.headers, "Content-Type": "application/json"}
    template = '"template": {"fontScale": NUMBER}'
    slides = '"slides": [{"id": "s1", "kind": "lyric", "lines": ["x"]}]'
    for number in ("NaN", "Infinity", "-Infinity", "1e999"):
        content = "{" + slides + ", " + template.replace("NUMBER", number) + "}"
        for method, url, body in (
            ("POST", f"/api/workspaces/{ws}/items", '{"kind": "song", "title": "S", "content": '),
            ("PUT", f"/api/items/{made['id']}", '{"title": "S", "version": 1, "content": '),
        ):
            r = client.request(method, url, content=(body + content + "}").encode(), headers=sent)
            assert r.status_code == 422, (method, number, r.text)
            assert (
                r.json()["detail"][0]["msg"] == "content.template.fontScale must be a finite number"
            )
        r = client.patch(
            f"/api/workspaces/{ws}/settings",
            content=b'{"settings": {"fadeMs": ' + number.encode() + b"}}",
            headers=sent,
        )
        assert r.status_code == 422 and r.json()["detail"][0]["loc"] == [
            "body",
            "settings",
            "fadeMs",
        ], r.text
    assert [i["title"] for i in ada.get(f"/api/workspaces/{ws}/items").json()] == ["Amazing Grace"]
    assert ada.get(f"/api/items/{made['id']}").json()["version"] == 1


def test_words_that_look_like_numbers_are_kept(ada):
    lines = ["NaN and Infinity", "1e999 reasons", "9" * 400]
    made = ada.post(f"/api/workspaces/{ada.personal}/items", json=song("Infinity", lines))
    assert made.status_code == 201, made.text
    item = ada.get(f"/api/items/{made.json()['id']}").json()
    assert item["content"]["slides"][0]["lines"] == lines
    big = song("Big")
    big["content"]["template"]["fontScale"] = 1e300
    assert ada.post(f"/api/workspaces/{ada.personal}/items", json=big).status_code == 201


def test_a_scripture_item_keeps_its_import_settings(ada):
    content = {
        "slides": [{"id": "s1", "kind": "scripture", "lines": ["x"], "reference": "John 3:16"}],
        "versesPerSlide": 3,
        "keepLineBreaks": True,
    }
    r = ada.post(
        f"/api/workspaces/{ada.personal}/items",
        json={"kind": "scripture", "title": "S", "content": content},
    )
    assert r.status_code == 201, r.text
    kept = ada.get(f"/api/items/{r.json()['id']}").json()["content"]
    assert kept["versesPerSlide"] == 3 and kept["keepLineBreaks"] is True
    for bad in (0, 11):
        r = ada.post(
            f"/api/workspaces/{ada.personal}/items",
            json={"kind": "scripture", "title": "S", "content": {**content, "versesPerSlide": bad}},
        )
        assert r.status_code in (400, 422), bad
