from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003"
down_revision: str | Sequence[str] | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

LISTEN_ONLY = """
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'auth')
     and exists (select 1 from information_schema.tables
                 where table_schema = 'realtime' and table_name = 'messages') then
    execute $f$
      create or replace function public.ow_may_listen(wanted text) returns boolean
        language sql stable security definer set search_path = ''
        as $body$
          select exists (
            select 1 from public.listener_grants g
            where g.viewer_id = auth.uid() and g.topic = wanted and g.expires_at > now()
          )
        $body$
    $f$;
    execute 'revoke all on function public.ow_may_listen(text) from public';
    execute 'grant execute on function public.ow_may_listen(text) to authenticated';
    execute 'drop policy if exists openworship_listen on realtime.messages';
    execute $p$
      create policy openworship_listen on realtime.messages
        for select to authenticated
        using (
          realtime.messages.extension = 'broadcast'
          and public.ow_may_listen((select realtime.topic()))
        )
    $p$;
  end if;
end
$$;
"""


def upgrade() -> None:
    op.create_table(
        "listener_grants",
        sa.Column("viewer_id", sa.Uuid(), nullable=False),
        sa.Column("topic", sa.Text(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("viewer_id", "topic"),
    )
    op.execute("alter table listener_grants enable row level security")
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
    op.execute("drop function if exists public.ow_may_listen(text)")
    op.drop_table("listener_grants")
