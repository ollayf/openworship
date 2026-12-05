from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0007"
down_revision: str | Sequence[str] | None = "0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SWITCH_OFF_KEYS_WITHOUT_THE_RIGHT = """
update agent_keys k set switched_off_at = now()
where k.switched_off_at is null
  and not exists (
    select 1 from memberships m
    join workspaces w on w.id = m.workspace_id
    where m.workspace_id = k.workspace_id
      and m.user_id = k.user_id
      and (w.kind = 'personal' or m.role in ('owner', 'admin'))
  )
"""


def upgrade() -> None:
    op.create_table(
        "agent_changes",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("workspace_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=True),
        sa.Column("agent_key_id", sa.Uuid(), nullable=True),
        sa.Column("target_kind", sa.Text(), nullable=False),
        sa.Column("target_id", sa.Uuid(), nullable=False),
        sa.Column("name_before", sa.Text(), nullable=False, server_default=""),
        sa.Column("before", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("version_after", sa.Integer(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("undone_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("target_kind in ('item','set')", name="agent_changes_target_kind"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["agent_key_id"], ["agent_keys.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("agent_changes_workspace", "agent_changes", ["workspace_id", "created_at"])
    op.create_index("agent_changes_created", "agent_changes", ["created_at"])
    op.create_index("agent_changes_target", "agent_changes", ["target_id", "created_at"])
    op.execute("alter table agent_changes enable row level security")
    op.execute(SWITCH_OFF_KEYS_WITHOUT_THE_RIGHT)


def downgrade() -> None:
    op.drop_index("agent_changes_target", table_name="agent_changes")
    op.drop_index("agent_changes_created", table_name="agent_changes")
    op.drop_index("agent_changes_workspace", table_name="agent_changes")
    op.drop_table("agent_changes")
