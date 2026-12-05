import json

import httpx
import pytest
from test_agents import agent_for, fixture_get

from app.features.scripture import service as scripture_service
from app.settings import get_settings

NIV_REFUSED = "NIV isn't available with this server's YouVersion key. Pick another version."
NIV_TOLD = (
    f"{NIV_REFUSED} The app can't use NIV either for now, so there is nothing for your person "
    "to add there. Versions that load here: ESV, NKJV, NLT, KJV, ASV. More are listed in guide "
    "topic scripture."
)


class FakeYouVersion:
    def __init__(self, readable=(12, 59, 3034), page=2):
        self.readable = list(readable)
        self.page = page
        self.asked: list[tuple[str, dict]] = []
        self.list_status = 200
        self.passage_status = 200

    def get(self, url, params=None, headers=None, timeout=None):
        params = dict(params or {})
        self.asked.append((url, params))
        assert headers == {"X-YVP-App-Key": "test-key"}
        path = url.removeprefix(scripture_service.YOUVERSION + "/")
        if path == "bibles":
            if self.list_status != 200 or params.get("language_ranges[]") != "*":
                return httpx.Response(self.list_status or 422, json={"message": "no"})
            start = int(params.get("page_token") or 0)
            data = [{"id": i, "abbreviation": f"V{i}"} for i in self.readable]
            chunk = data[start : start + self.page]
            more = start + self.page < len(data)
            body = {"data": chunk, "next_page_token": str(start + self.page) if more else None}
            return httpx.Response(200, json=body)
        bible = int(path.split("/")[1])
        if bible not in self.readable:
            return httpx.Response(403, json={"message": "Forbidden"})
        if self.passage_status != 200:
            return httpx.Response(self.passage_status, json={"message": "Connection terminated"})
        return httpx.Response(200, json={"reference": "John 3:16", "content": ""})

    def list_calls(self) -> int:
        return sum(1 for url, _ in self.asked if url.endswith("/bibles"))


@pytest.fixture
def youversion(monkeypatch):
    fake = FakeYouVersion()
    monkeypatch.setattr(get_settings(), "youversion_app_key", "test-key")
    monkeypatch.setattr(scripture_service.httpx, "get", fake.get)
    scripture_service.forget_readable()
    yield fake
    scripture_service.forget_readable()


@pytest.fixture
def clock(monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(scripture_service.time, "monotonic", lambda: now[0])
    return now


def test_the_server_reads_every_page_of_what_its_key_may_read_once_a_day(youversion, clock):
    assert scripture_service.readable_youversion() == frozenset({12, 59, 3034})
    assert youversion.list_calls() == 2
    assert [p.get("page_token") for _, p in youversion.asked] == [None, "2"]
    assert scripture_service.readable_youversion() == frozenset({12, 59, 3034})
    assert youversion.list_calls() == 2
    youversion.readable.append(111)
    clock[0] += scripture_service.READABLE_SECONDS - 1
    assert 111 not in scripture_service.readable_youversion()
    clock[0] += 2
    assert 111 in scripture_service.readable_youversion()
    assert youversion.list_calls() == 4


def test_an_unreadable_list_behaves_as_no_key_and_is_tried_again_later(youversion, clock):
    youversion.list_status = 500
    assert scripture_service.readable_youversion() is None
    assert scripture_service.readable_youversion() is None
    assert youversion.list_calls() == 1
    youversion.list_status = 200
    clock[0] += scripture_service.RETRY_SECONDS + 1
    assert scripture_service.readable_youversion() == frozenset({12, 59, 3034})


def test_a_key_that_reads_nothing_behaves_as_no_key(youversion):
    youversion.readable = []
    assert scripture_service.readable_youversion() is None


def test_no_key_asks_youversion_nothing(youversion, monkeypatch):
    monkeypatch.setattr(get_settings(), "youversion_app_key", "")
    assert scripture_service.readable_youversion() is None
    assert youversion.asked == []


def test_the_page_reads_the_list_from_a_route_a_cache_may_keep(client, youversion):
    r = client.get("/api/scripture/versions")
    assert r.status_code == 200 and r.json() == {"youversion": [12, 59, 3034]}
    assert r.headers["cache-control"] == "public, max-age=3600, s-maxage=86400"
    youversion.list_status = 500
    scripture_service.forget_readable()
    r = client.get("/api/scripture/versions")
    assert r.json() == {"youversion": None} and r.headers["cache-control"] == "no-store"


def test_config_never_asks_youversion(client, youversion):
    r = client.get("/api/config")
    assert r.status_code == 200 and r.json()["youversion"] is True
    assert youversion.asked == []


def test_a_refused_version_says_so_plainly_and_is_not_the_servers_fault(ada, youversion):
    r = ada.get("/api/scripture/youversion/bibles/111/passages/JHN.3", params={"format": "html"})
    assert r.status_code == 403
    assert r.json()["detail"] == {"message": NIV_REFUSED, "code": "version_unavailable"}
    assert ada.get("/api/scripture/youversion/bibles/12/passages/JHN.3").status_code == 200
    youversion.passage_status = 500
    r = ada.get("/api/scripture/youversion/bibles/12/passages/JHN.3")
    assert r.status_code == 502 and "Try again" in r.json()["detail"]


def test_a_key_youversion_does_not_know_is_the_servers_fault(ada, youversion, monkeypatch):
    monkeypatch.setattr(get_settings(), "youversion_app_key", "test-key")
    youversion.passage_status = 401
    r = ada.get("/api/scripture/youversion/bibles/12/passages/JHN.3")
    assert r.status_code == 503 and ada.get("/api/me").status_code == 200


@pytest.fixture
def agent(ada, client, monkeypatch):
    from app.features.usage import service as usage

    monkeypatch.setattr(usage, "check", lambda call: None)
    monkeypatch.setattr(usage, "record", lambda *a, **k: None)
    monkeypatch.setattr(scripture_service, "live_get", fixture_get)
    monkeypatch.setattr(scripture_service, "readable_youversion", lambda: frozenset({12}))
    return agent_for(ada, client)


def test_an_agent_is_told_plainly_when_a_version_is_not_available(agent):
    scripture = {"references": ["John 3:16"], "versions": ["NIV"]}
    error = agent.refused("create_item", kind="scripture", scripture=scripture)
    assert error["message"] == NIV_TOLD and error["field"] == "scripture.versions.0"
    error = agent.refused(
        "create_item",
        kind="message",
        title="M",
        content={"slides": [{"passage": "John 3:16"}]},
        scripture={"versions": ["NIV"]},
    )
    assert error["message"] == NIV_TOLD
    guide = agent.ok("guide", topic="scripture")
    assert "yv:111" not in guide["versions"] and "yv:12" in guide["versions"]
    assert "ASV: American Standard Version (YouVersion yv:12)" in guide["rules"]
    assert "\n  NIV:" not in guide["rules"]


def test_an_agent_is_told_plainly_when_youversion_refuses_anyway(agent, monkeypatch):
    def refuse(source, path, params, timeout=20):
        return (403, b"") if source == "youversion" else fixture_get(source, path, params)

    monkeypatch.setattr(scripture_service, "live_get", refuse)
    error = agent.refused(
        "create_item",
        kind="scripture",
        scripture={"references": ["John 3:16"], "versions": ["ASV"]},
    )
    assert error["message"] == (
        "ASV isn't available with this server's YouVersion key. Pick another version."
    )
    assert json.dumps(error).count("Try again") == 0


def test_reading_the_list_stops_before_the_host_would(youversion, clock):
    def slow(url, params=None, headers=None, timeout=None):
        clock[0] += 8
        return youversion.get(url, params, headers, timeout)

    scripture_service.httpx.get = slow
    youversion.page = 1
    youversion.readable.append(1)
    assert scripture_service.readable_youversion() is None
    assert youversion.list_calls() == 3


def test_a_refused_version_names_close_ones_that_load(monkeypatch):
    from app.features.scripture import versions

    everyday = ["ESV", "NKJV", "NLT", "KJV"]
    assert versions.nearby("NIV", frozenset({12, 3034})) == [*everyday, "BSB"]
    assert versions.nearby("NIV", frozenset({12})) == [*everyday, "ASV"]
    assert versions.nearby("NIV", None) == [*everyday, "NRSVCE"]
    assert versions.nearby("ESV", None)[:3] == ["NKJV", "NLT", "KJV"]
    assert versions.nearby("NVI", None) == ["RV1960", "NTV", "PDT", "NLT", "ESV"]
    assert versions.nearby("yv:43", None)[:2] == ["CUNPS", "PCBS"]


def test_the_editors_lookup_waits_out_a_busy_bible_service(ada, monkeypatch):
    answers = [429, 429, 200]
    asked: list[str] = []
    waited: list[float] = []

    def get(url, **kwargs):
        asked.append(url)
        status = answers.pop(0) if answers else 429
        return httpx.Response(status, json=[{"verse": 16, "text": "For God so loved the world"}])

    monkeypatch.setattr(scripture_service.httpx, "get", get)
    monkeypatch.setattr(scripture_service.time, "sleep", waited.append)
    r = ada.get("/api/scripture/bolls/get-text/ESV/43/3/")
    assert r.status_code == 200 and "loved the world" in r.text
    assert len(asked) == 3 and waited == [0.5, 1.5]
    r = ada.get("/api/scripture/bolls/get-text/ESV/43/4/")
    assert r.status_code == 429
    assert len(asked) == 6


def test_a_busy_youversion_is_asked_again_before_the_editor_is_told(ada, youversion, monkeypatch):
    waited: list[float] = []
    monkeypatch.setattr(scripture_service.time, "sleep", waited.append)
    youversion.passage_status = 429
    r = ada.get("/api/scripture/youversion/bibles/12/passages/JHN.3")
    assert r.status_code == 429
    assert waited == [0.5, 1.5]
    passages_asked = [url for url, _ in youversion.asked if "/passages/" in url]
    assert len(passages_asked) == 3
