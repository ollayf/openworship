import importlib.util
from pathlib import Path

import pytest
from sqlalchemy import text

from app.db import get_engine

MIGRATION = (
    Path(__file__).resolve().parents[1]
    / "migrations"
    / "versions"
    / "0002_lock_tables_and_listen_only_channels.py"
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
  ('screen-abc', 'broadcast', '{"seq": 1}'), ('screen-other', 'broadcast', '{"seq": 1}');
"""


def load_policy() -> str:
    spec = importlib.util.spec_from_file_location("m0002", MIGRATION)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.LISTEN_ONLY


@pytest.fixture
def realtime():
    with get_engine().begin() as conn:
        conn.execute(text(SUPABASE_SHAPE))
        conn.execute(text(load_policy()))
    yield
    with get_engine().begin() as conn:
        conn.execute(text("drop schema realtime cascade; drop schema auth cascade;"))


def as_listener(conn, topic_claim, topic, listener=True):
    claims = f'{{"ow_listener": {str(listener).lower()}, "ow_topic": "{topic_claim}"}}'
    conn.execute(text("set local role authenticated"))
    conn.execute(text("select set_config('request.jwt.claims', :c, true)"), {"c": claims})
    conn.execute(text("select set_config('realtime.topic', :t, true)"), {"t": topic})


def test_listener_may_join_only_its_own_topic(realtime):
    with get_engine().connect() as conn, conn.begin():
        as_listener(conn, "screen-abc", "screen-abc")
        assert conn.execute(text("select count(*) from realtime.messages")).scalar() > 0
    with get_engine().connect() as conn, conn.begin():
        as_listener(conn, "screen-abc", "screen-other")
        assert conn.execute(text("select count(*) from realtime.messages")).scalar() == 0


def test_signed_in_people_without_a_listener_pass_read_nothing(realtime):
    with get_engine().connect() as conn, conn.begin():
        as_listener(conn, "screen-abc", "screen-abc", listener=False)
        assert conn.execute(text("select count(*) from realtime.messages")).scalar() == 0


def test_listener_cannot_send(realtime):
    with get_engine().connect() as conn:
        trans = conn.begin()
        as_listener(conn, "screen-abc", "screen-abc")
        with pytest.raises(Exception) as err:
            conn.execute(
                text(
                    "insert into realtime.messages (topic, extension) "
                    "values ('screen-abc', 'broadcast')"
                )
            )
        assert "row-level security" in str(err.value)
        trans.rollback()
