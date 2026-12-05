import os
import sys
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND / "scripts"))

import dev_db

_server = dev_db.start("openworship_test")
os.environ["OW_DATABASE_URL"] = dev_db.url("openworship_test")
os.environ["OW_MODE"] = "local"
os.environ["OW_MEDIA_DIR"] = str(BACKEND / ".data" / "test-media")
os.environ["OW_CRON_SECRET"] = "test-cron"
os.environ["OW_PUBLIC_ORIGIN"] = "http://ow.test"

import migrate
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.adapters import get_signin
from app.db import get_engine
from app.features.scripture import passages
from app.main import create_app

migrate.upgrade(dev_db.url("openworship_test"))

TABLES = (
    "agent_changes, agent_keys, usage_lines, listener_grants, feedback, invitations, media_files, "
    "set_links, live_sessions, set_entries, sets, items, memberships, workspaces, users"
)


@pytest.fixture(autouse=True)
def clean_db():
    with get_engine().begin() as conn:
        conn.execute(text(f"truncate {TABLES} cascade"))
    passages.KEPT.clear()
    yield


@pytest.fixture
def app():
    return create_app()


class Person:
    def __init__(self, client: TestClient, email: str, name: str | None = None):
        self.client = client
        self.email = email
        self.token = get_signin().issue(email, email.split("@")[0] if name is None else name)
        self.headers = {"Authorization": f"Bearer {self.token}"}
        me = self.get("/api/me").json()
        self.id = me["user"]["id"]
        self.personal = next(w["id"] for w in me["workspaces"] if w["kind"] == "personal")

    def get(self, url, **kw):
        return self.client.get(url, headers=self.headers, **kw)

    def post(self, url, **kw):
        return self.client.post(url, headers=self.headers, **kw)

    def put(self, url, **kw):
        return self.client.put(url, headers=self.headers, **kw)

    def patch(self, url, **kw):
        return self.client.patch(url, headers=self.headers, **kw)

    def delete(self, url, **kw):
        return self.client.delete(url, headers=self.headers, **kw)


@pytest.fixture
def client(app):
    with TestClient(app) as c:
        yield c


@pytest.fixture
def ada(client):
    return Person(client, "ada@example.test")


@pytest.fixture
def ben(client):
    return Person(client, "ben@example.test")


def song(title="Amazing Grace", lines=("Amazing grace how sweet the sound",)):
    return {
        "kind": "song",
        "title": title,
        "content": {
            "slides": [{"id": "s1", "kind": "lyric", "lines": list(lines), "section": "Verse 1"}],
            "template": {"align": "center"},
        },
    }
