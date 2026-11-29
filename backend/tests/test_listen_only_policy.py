import importlib.util
from pathlib import Path

import pytest
from sqlalchemy import text

from app.db import get_engine

MIGRATION = (
    Path(__file__).resolve().parents[1] / "migrations" / "versions" / "0003_listener_grants.py"
)

SUPABASE_SHAPE = """
drop schema if exists realtime cascade;
drop schema if exists auth cascade;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
end $$;
create schema auth;
create function auth.jwt() returns jsonb language sql stable
  as $f$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $f$;
create function auth.uid() returns uuid language sql stable
  as $f$ select nullif(auth.jwt() ->> 'sub', '')::uuid $f$;
create schema realtime;
create table realtime.messages (
  id bigserial primary key, topic text not null, extension text not null, payload jsonb
);
create function realtime.topic() returns text language sql stable
  as $f$ select current_setting('realtime.topic', true) $f$;
alter table realtime.messages enable row level security;
grant usage on schema realtime, auth to authenticated;
grant select, insert on realtime.messages to authenticated;
grant usage on sequence realtime.messages_id_seq to authenticated;
insert into realtime.messages (topic, extension, payload) values
  ('screen-abc', 'broadcast', '{"seq": 1}'), ('screen-other', 'broadcast', '{"seq": 1}'),
  ('screen-old', 'broadcast', '{"seq": 1}');
"""


def load_policy() -> str:
    spec = importlib.util.spec_from_file_location("m0003", MIGRATION)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.LISTEN_ONLY


VIEWER = "11111111-1111-4111-8111-111111111111"
STRANGER = "22222222-2222-4222-8222-222222222222"


@pytest.fixture
def realtime():
    with get_engine().begin() as conn:
        conn.execute(text(SUPABASE_SHAPE))
        conn.execute(text(load_policy()))
        conn.execute(
            text(
                "insert into listener_grants (viewer_id, topic, expires_at) values "
                "(:v, 'screen-abc', now() + interval '1 hour'), "
                "(:v, 'screen-old', now() - interval '1 minute')"
            ),
            {"v": VIEWER},
        )
    yield
    with get_engine().begin() as conn:
        conn.execute(text("drop schema realtime cascade; drop schema auth cascade;"))
        conn.execute(text("drop function if exists public.ow_may_listen(text)"))


def as_viewer(conn, viewer, topic):
    claims = f'{{"sub": "{viewer}", "role": "authenticated", "is_anonymous": true}}'
    conn.execute(text("set local role authenticated"))
    conn.execute(text("select set_config('request.jwt.claims', :c, true)"), {"c": claims})
    conn.execute(text("select set_config('realtime.topic', :t, true)"), {"t": topic})


def visible(viewer, topic):
    with get_engine().connect() as conn, conn.begin():
        as_viewer(conn, viewer, topic)
        return conn.execute(text("select count(*) from realtime.messages")).scalar()


def test_viewer_hears_only_the_topic_it_was_granted(realtime):
    assert visible(VIEWER, "screen-abc") > 0
    assert visible(VIEWER, "screen-other") == 0


def test_expired_grants_and_strangers_hear_nothing(realtime):
    assert visible(VIEWER, "screen-old") == 0
    assert visible(STRANGER, "screen-abc") == 0


def test_viewer_cannot_send_or_read_grants(realtime):
    with get_engine().connect() as conn:
        trans = conn.begin()
        as_viewer(conn, VIEWER, "screen-abc")
        with pytest.raises(Exception) as err:
            conn.execute(
                text(
                    "insert into realtime.messages (topic, extension) "
                    "values ('screen-abc', 'broadcast')"
                )
            )
        assert "row-level security" in str(err.value)
        trans.rollback()
    with get_engine().connect() as conn:
        trans = conn.begin()
        as_viewer(conn, VIEWER, "screen-abc")
        with pytest.raises(Exception) as err:
            conn.execute(text("select * from listener_grants"))
        assert "permission denied" in str(err.value)
        trans.rollback()
