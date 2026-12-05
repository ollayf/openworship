from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0008"
down_revision: str | Sequence[str] | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "agent_changes",
        sa.Column("action", sa.Text(), nullable=False, server_default="changed"),
    )
    op.create_check_constraint(
        "agent_changes_action", "agent_changes", "action in ('made','changed','deleted')"
    )


def downgrade() -> None:
    op.drop_constraint("agent_changes_action", "agent_changes", type_="check")
    op.drop_column("agent_changes", "action")
