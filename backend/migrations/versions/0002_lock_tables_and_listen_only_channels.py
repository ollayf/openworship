from collections.abc import Sequence

from alembic import op

revision: str = "0002"
down_revision: str | Sequence[str] | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = [
    "users",
    "workspaces",
    "memberships",
    "items",
    "sets",
    "set_entries",
    "live_sessions",
    "set_links",
    "media_files",
    "invitations",
    "feedback",
]

LISTEN_ONLY = """
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'realtime')
     and exists (select 1 from information_schema.tables
                 where table_schema = 'realtime' and table_name = 'messages') then
    execute 'drop policy if exists openworship_listen on realtime.messages';
    execute $p$
      create policy openworship_listen on realtime.messages
        for select to authenticated
        using (
          (auth.jwt() ->> 'ow_listener')::boolean is true
          and realtime.topic() = (auth.jwt() ->> 'ow_topic')
          and realtime.messages.extension = 'broadcast'
        )
    $p$;
  end if;
end
$$;
"""


def upgrade() -> None:
    for table in TABLES:
        op.execute(f"alter table {table} enable row level security")
    op.execute(LISTEN_ONLY)


def downgrade() -> None:
    op.execute(
        """
        do $$
        begin
          if exists (select 1 from information_schema.tables
                     where table_schema = 'realtime' and table_name = 'messages') then
            execute 'drop policy if exists openworship_listen on realtime.messages';
          end if;
        end
        $$;
        """
    )
    for table in TABLES:
        op.execute(f"alter table {table} disable row level security")
