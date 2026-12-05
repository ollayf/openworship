from collections.abc import Sequence

from alembic import op

revision: str = "0009"
down_revision: str | Sequence[str] | None = "0008"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

WIDE = "action in ('made','changed','deleted','link_on','link_off')"
NARROW = "action in ('made','changed','deleted')"


def upgrade() -> None:
    op.drop_constraint("agent_changes_action", "agent_changes", type_="check")
    op.create_check_constraint("agent_changes_action", "agent_changes", WIDE)


def downgrade() -> None:
    op.execute("DELETE FROM agent_changes WHERE action IN ('link_on','link_off')")
    op.drop_constraint("agent_changes_action", "agent_changes", type_="check")
    op.create_check_constraint("agent_changes_action", "agent_changes", NARROW)
