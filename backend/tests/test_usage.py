import uuid

import pytest
from fastapi import HTTPException
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.db import get_engine
from app.features.usage import service as usage
from app.features.usage.models import UsageLine
from app.features.workspaces.models import User
from app.settings import UsageLimits, get_settings


def person(email: str) -> uuid.UUID:
    with Session(get_engine()) as db:
        user = User(id=uuid.uuid4(), email=email, display_name=email.split("@")[0])
        db.add(user)
        db.commit()
        return user.id


def lines(where: str = "true") -> list[UsageLine]:
    with Session(get_engine()) as db:
        return list(db.scalars(select(UsageLine).where(text(where)).order_by(UsageLine.id)))


def calls(call: usage.Call, n: int, outcome: str = "ok") -> None:
    with get_engine().begin() as conn:
        conn.execute(
            text(
                "insert into usage_lines (user_id, key_id, workspace_id, kind, name, outcome, "
                "ms, size) select :u, :k, :w, :kind, :name, :outcome, 5, 10 "
                "from generate_series(1, :n)"
            ),
            {
                "u": call.user_id,
                "k": call.key_id,
                "w": call.workspace_id,
                "kind": call.kind,
                "name": call.name,
                "outcome": outcome,
                "n": n,
            },
        )


def age(seconds: int) -> None:
    with get_engine().begin() as conn:
        conn.execute(
            text("update usage_lines set at = at - make_interval(secs => :s)"), {"s": seconds}
        )


def refused(call: usage.Call) -> HTTPException:
    with pytest.raises(HTTPException) as caught:
        usage.check(call)
    return caught.value


@pytest.fixture
def limits(monkeypatch):
    def set_limits(**values):
        monkeypatch.setitem(get_settings().usage_limits, "agent", UsageLimits(**values))

    return set_limits


@pytest.fixture
def ada_call():
    return usage.Call(person("ada@example.test"), "agent", "view", uuid.uuid4(), uuid.uuid4())


def test_defaults_are_liberal():
    assert get_settings().usage_limits["agent"] == UsageLimits(minute=60, hour=600, day=3000)
    assert get_settings().usage_keep_days == 90


def test_a_short_wait_is_said_in_seconds():
    assert usage.wait_words(1) == "1 second"
    assert usage.wait_words(3) == "3 seconds"
    assert usage.wait_words(59) == "59 seconds"
    assert usage.wait_words(60) == "1 minute"
    assert usage.wait_words(61) == "2 minutes"


def test_minute_limit_refuses_then_lets_through(ada_call):
    calls(ada_call, 59)
    usage.check(ada_call)
    calls(ada_call, 1)
    err = refused(ada_call)
    assert err.status_code == 429
    assert 1 <= err.detail["retry_after"] <= 60
    assert err.headers["Retry-After"] == str(err.detail["retry_after"])
    assert err.detail["message"].endswith(
        f"try again in {usage.wait_words(err.detail['retry_after'])}"
    )
    age(61)
    usage.check(ada_call)


@pytest.mark.parametrize(
    ("window", "seconds", "settings"),
    [
        ("hour", 3600, {"minute": 1000, "hour": 5, "day": 1000}),
        ("day", 86400, {"minute": 1000, "hour": 1000, "day": 5}),
    ],
)
def test_longer_windows_refuse_then_let_through(ada_call, limits, window, seconds, settings):
    limits(**settings)
    calls(ada_call, 5)
    age(seconds - 600)
    err = refused(ada_call)
    assert 590 <= err.detail["retry_after"] <= 600
    assert err.detail["message"].endswith("try again in 10 minutes")
    age(601)
    usage.check(ada_call)


def test_wait_is_true_when_calls_spread_out(ada_call, limits):
    limits(minute=1000, hour=3, day=1000)
    calls(ada_call, 1)
    age(3000)
    calls(ada_call, 2)
    err = refused(ada_call)
    assert 590 <= err.detail["retry_after"] <= 600


def test_wait_is_true_when_over_the_limit(ada_call, limits):
    limits(minute=1000, hour=2, day=1000)
    calls(ada_call, 1)
    age(3000)
    calls(ada_call, 1)
    age(300)
    calls(ada_call, 1)
    err = refused(ada_call)
    assert 3290 <= err.detail["retry_after"] <= 3300


def test_errors_count_and_refusals_do_not(ada_call, limits):
    limits(minute=3, hour=100, day=100)
    calls(ada_call, 2, "error")
    calls(ada_call, 50, "refused")
    usage.check(ada_call)
    calls(ada_call, 1)
    refused(ada_call)
    refused(ada_call)
    assert len(lines("outcome = 'refused'")) == 52


def test_refusal_is_logged(ada_call, limits):
    limits(minute=0, hour=100, day=100)
    refused(ada_call)
    (line,) = lines()
    assert line.outcome == "refused" and line.name == "view" and line.kind == "agent"
    assert line.user_id == ada_call.user_id
    assert line.key_id == ada_call.key_id and line.workspace_id == ada_call.workspace_id


def test_people_are_counted_apart(ada_call, limits):
    limits(minute=3, hour=100, day=100)
    ben = usage.Call(person("ben@example.test"), "agent", "view")
    calls(ada_call, 3)
    refused(ada_call)
    usage.check(ben)


def test_kinds_are_counted_apart(ada_call, limits):
    limits(minute=3, hour=100, day=100)
    calls(ada_call, 3)
    usage.check(usage.Call(ada_call.user_id, "other", "export"))


def test_record_writes_after_caller_rolls_back(ada_call):
    with Session(get_engine()) as db:
        db.add(User(id=uuid.uuid4(), email="gone@example.test"))
        db.flush()
        usage.record(ada_call, "ok", 12, 340)
        db.rollback()
    (line,) = lines()
    assert line.outcome == "ok" and line.ms == 12 and line.size == 340
    assert line.at is not None


def test_record_keeps_errors_short(ada_call):
    usage.record(ada_call, "error", 3, 0, "ValueError", "x" * 5000, "slides[2].lines")
    (line,) = lines()
    assert line.error_kind == "ValueError" and line.error_field == "slides[2].lines"
    assert len(line.error_message) == usage.MESSAGE_LENGTH


def test_record_never_raises(caplog):
    usage.record(usage.Call(uuid.uuid4(), "agent", "view"), "ok", 1)
    assert lines() == []
    assert "Could not write a usage line" in caplog.text


def test_purge_removes_old_lines(ada_call, client):
    calls(ada_call, 2)
    age(91 * 86400)
    calls(ada_call, 1)
    r = client.get("/api/maintenance/purge", headers={"Authorization": "Bearer test-cron"})
    assert r.json()["usage_lines"] == 2
    assert len(lines()) == 1


def test_lines_go_with_the_account(ada, ben):
    usage.record(usage.Call(uuid.UUID(ada.id), "agent", "view"), "ok", 1)
    usage.record(usage.Call(uuid.UUID(ben.id), "agent", "view"), "ok", 1)
    assert ada.delete("/api/me").status_code < 300
    assert [str(line.user_id) for line in lines()] == [ben.id]


def test_report_on_sample_lines(ada_call):
    import usage_report

    ben = usage.Call(person("ben@example.test"), "agent", "create_item")
    calls(ada_call, 4)
    calls(ben, 2)
    calls(ada_call, 3, "refused")
    usage.record(ben, "error", 1500, 20, "ValidationError", "Too many lines", "slides[0].lines")
    age(86400)
    usage.record(ada_call, "ok", 2500, 99)
    with get_engine().connect() as conn:
        out = usage_report.report(conn, 7)
        assert conn.execute(text("show transaction_read_only")).scalar() == "on"
        conn.rollback()
    for title in ("Calls per day", "Calls per person", "Calls per tool", "Refusals", "Errors"):
        assert title in out
    assert "busiest min" in out and "Slowest calls" in out
    assert "ada@example.test" in out and "ben@example.test" in out
    assert "ValidationError" in out and "Too many lines" in out and "slides[0].lines" in out
    assert "create_item" in out and "2500" in out
    assert len(lines()) == 11
