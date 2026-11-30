from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0004"
down_revision: str | Sequence[str] | None = "0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "listener_grants", sa.Column("checked_in_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.create_index("listener_grants_checked_in", "listener_grants", ["topic", "checked_in_at"])


def downgrade() -> None:
    op.drop_index("listener_grants_checked_in", table_name="listener_grants")
    op.drop_column("listener_grants", "checked_in_at")
