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


def test_sentry_gets_no_frame_variables_or_request_bodies(monkeypatch):
    import sentry_sdk

    from app import main
    from app.settings import get_settings

    started = []
    monkeypatch.setattr(sentry_sdk, "init", lambda **options: started.append(options))
    monkeypatch.setattr(get_settings(), "sentry_dsn", "https://key@sentry.example.test/1")
    main.create_app()
    assert len(started) == 1
    assert started[0]["data_collection"] == {"stack_frame_variables": False, "http_bodies": []}
    assert started[0]["dsn"] == "https://key@sentry.example.test/1"

    from sentry_sdk.client import _get_options

    resolved = _get_options(**started[0])["data_collection"]
    assert resolved["stack_frame_variables"] is False and resolved["http_bodies"] == []
    assert _get_options(dsn=None)["data_collection"]["stack_frame_variables"] is True
