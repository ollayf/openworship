import json
from pathlib import Path

from conftest import song

PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000001000000010806000000"
    "1f15c4890000000d49444154789c6300010000000500010d0a2db40000000049454e44ae426082"
)


def test_media_upload_dedupe_usage_and_serve(ada, client):
    ws = ada.personal
    r = ada.post(f"/api/workspaces/{ws}/media", files={"file": ("a.png", PNG, "image/png")})
    assert r.status_code == 201
    first = r.json()
    again = ada.post(
        f"/api/workspaces/{ws}/media", files={"file": ("b.png", PNG, "image/png")}
    ).json()
    assert again["id"] == first["id"]
    assert ada.get(f"/api/workspaces/{ws}/media/usage").json()["used"] == len(PNG)
    served = client.get(first["url"])
    assert served.status_code == 200 and served.content == PNG
    bad = ada.post(
        f"/api/workspaces/{ws}/media", files={"file": ("a.exe", b"MZ", "application/x-msdownload")}
    )
    assert bad.status_code == 400
    assert client.get("/api/media/files/../../pyproject.toml").status_code == 404
    from app.settings import get_settings

    settings = get_settings()
    old = settings.workspace_media_quota_bytes
    settings.workspace_media_quota_bytes = len(PNG) + 1
    try:
        other = PNG + b"x"
        full = ada.post(
            f"/api/workspaces/{ws}/media", files={"file": ("c.png", other, "image/png")}
        )
        assert full.status_code == 413 and full.json()["detail"]["code"] == "quota"
    finally:
        settings.workspace_media_quota_bytes = old
    ada.post(f"/api/workspaces/{ws}/media/delete", json={"url": first["url"]})
    assert ada.get(f"/api/workspaces/{ws}/media/usage").json()["used"] == 0


def test_feedback_requires_sign_in(ada, client):
    body = {"message": "hi", "category": "Encouragement"}
    assert client.post("/api/feedback", json=body).status_code == 401
    assert ada.post("/api/feedback", json=body).status_code == 204
    assert ada.post("/api/feedback", json={**body, "category": "spam"}).status_code == 422


def test_export_and_import_round_trip(ada, ben):
    ws = ada.personal
    a = ada.post(f"/api/workspaces/{ws}/items", json=song("A")).json()
    ada.post(f"/api/workspaces/{ws}/sets", json={"title": "S", "entries": [{"item_id": a["id"]}]})
    file = ada.get(f"/api/workspaces/{ws}/export").json()
    assert file["format"] == "openworship" and len(file["items"]) == 1 and len(file["sets"]) == 1
    r = ben.post(f"/api/workspaces/{ben.personal}/import", json={"file": file}).json()
    assert r == {"items": 1, "sets": 1, "skipped": []}
    items = ben.get(f"/api/workspaces/{ben.personal}/items").json()
    assert items[0]["id"] != a["id"]
    sets = ben.get(f"/api/workspaces/{ben.personal}/sets").json()
    assert sets[0]["entries"][0]["item_id"] == items[0]["id"]


def test_phyto_import(ada):
    phyto = {
        "version": 2,
        "min_reader_version": 2,
        "exported_at": "2026-01-01",
        "sets": [
            {
                "id": "11111111-1111-4111-8111-111111111111",
                "name": "Old song",
                "kind": "song",
                "slides": [{"id": "x", "kind": "lyric", "lines": ["hi"], "legacyField": 1}],
                "groupIds": ["g"],
                "shared": False,
                "createdAt": 1,
                "updatedAt": 2,
            },
            {
                "id": "abc",
                "name": "Mixed",
                "kind": "mixed",
                "slides": [{"id": "y", "kind": "image"}],
            },
        ],
        "gatherings": [
            {
                "id": "22222222-2222-4222-8222-222222222222",
                "name": "Easter",
                "setIds": ["11111111-1111-4111-8111-111111111111", "abc", "missing"],
                "share_token": "t",
            }
        ],
    }
    r = ada.post(f"/api/workspaces/{ada.personal}/import", json={"file": phyto}).json()
    assert r == {"items": 2, "sets": 1, "skipped": []}
    items = {i["title"]: i for i in ada.get(f"/api/workspaces/{ada.personal}/items").json()}
    assert items["Mixed"]["kind"] == "media"
    assert "legacyField" not in items["Old song"]["content"]["slides"][0]
    s = ada.get(f"/api/workspaces/{ada.personal}/sets").json()[0]
    assert s["title"] == "Easter" and len(s["entries"]) == 2
    again = ada.post(f"/api/workspaces/{ada.personal}/import", json={"file": phyto}).json()
    assert again["items"] == 2
    assert len(ada.get(f"/api/workspaces/{ada.personal}/items").json()) == 2
    replaced = ada.post(
        f"/api/workspaces/{ada.personal}/import",
        json={"file": {"version": 2, "sets": []}, "mode": "replace"},
    ).json()
    assert replaced["items"] == 0
    assert ada.get(f"/api/workspaces/{ada.personal}/items").json() == []


def test_purge_needs_secret_and_purges(ada, client):
    from sqlalchemy import text

    from app.db import get_engine

    assert client.get("/api/maintenance/purge").status_code == 401
    item = ada.post(f"/api/workspaces/{ada.personal}/items", json=song()).json()
    ada.delete(f"/api/items/{item['id']}")
    with get_engine().begin() as conn:
        conn.execute(text("update items set deleted_at = now() - interval '31 days'"))
    r = client.get("/api/maintenance/purge", headers={"Authorization": "Bearer test-cron"}).json()
    assert r["items"] == 1
    assert ada.post(f"/api/items/{item['id']}/restore").status_code == 404


def test_config_and_dev_signin(client):
    cfg = client.get("/api/config").json()
    assert cfg["signin"] == "local" and cfg["liveChannel"] == "local"
    people = client.get("/api/dev/people").json()
    token = client.post("/api/dev/signin", json={"email": people[0]["email"]}).json()["token"]
    assert client.get("/api/me", headers={"Authorization": f"Bearer {token}"}).status_code == 200


def test_rls_enabled_on_every_table():
    from sqlalchemy import text

    from app.db import get_engine

    with get_engine().connect() as conn:
        rows = conn.execute(
            text(
                "select relname, relrowsecurity from pg_class c join pg_namespace n "
                "on n.oid = c.relnamespace where n.nspname = 'public' and relkind = 'r' "
                "and relname <> 'alembic_version'"
            )
        ).all()
    assert rows and all(secure for _, secure in rows)


def test_openapi_is_current():
    from app.main import create_app

    schema = create_app().openapi()
    path = Path(__file__).resolve().parents[2] / "frontend" / "src" / "api" / "openapi.json"
    if path.exists():
        assert json.loads(path.read_text()) == schema, "Run `npm run api:generate` in frontend/"


def test_import_is_all_or_nothing(ada, monkeypatch):
    from app.features.exchange import service as exchange

    ws = ada.personal
    ada.post(f"/api/workspaces/{ws}/items", json=song("Keep me"))
    real = exchange.sets.create

    def boom(*args, **kwargs):
        raise RuntimeError("disk full")

    monkeypatch.setattr(exchange.sets, "create", boom)
    file = {
        "version": 2,
        "sets": [{"id": "x", "name": "New", "kind": "song", "slides": []}],
        "gatherings": [{"id": "g", "name": "G", "setIds": ["x"]}],
    }
    import pytest

    with pytest.raises(RuntimeError):
        ada.post(f"/api/workspaces/{ws}/import", json={"file": file, "mode": "replace"})
    monkeypatch.setattr(exchange.sets, "create", real)
    titles = [i["title"] for i in ada.get(f"/api/workspaces/{ws}/items").json()]
    assert titles == ["Keep me"]


def test_phyto_import_keeps_song_settings(ada):
    file = {
        "version": 2,
        "sets": [
            {
                "id": "set-chords",
                "name": "10,000 Reasons",
                "kind": "song",
                "slides": [{"id": "s1", "kind": "lyric", "lines": ["Bless the (C)Lord"]}],
                "chords": {"key": "G", "display": "numbers", "hidden": True},
                "songLayout": "response",
                "customBreaks": True,
            }
        ],
    }
    ada.post(f"/api/workspaces/{ada.personal}/import", json={"file": file})
    item = ada.get(f"/api/workspaces/{ada.personal}/items").json()[0]
    assert item["content"]["chords"] == {"key": "G", "display": "numbers", "hidden": True}
    assert item["content"]["songLayout"] == "response" and item["content"]["customBreaks"]
