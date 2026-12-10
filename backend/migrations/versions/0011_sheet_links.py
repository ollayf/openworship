from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0011"
down_revision: str | Sequence[str] | None = "0010"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

NEW_CODE = "replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')"


def upgrade() -> None:
    op.add_column(
        "live_sessions",
        sa.Column("sheet_code", sa.Text(), nullable=False, server_default=sa.text(NEW_CODE)),
    )
    op.create_unique_constraint("live_sessions_sheet_code_key", "live_sessions", ["sheet_code"])
    op.execute("DELETE FROM set_links")


def downgrade() -> None:
    op.drop_constraint("live_sessions_sheet_code_key", "live_sessions", type_="unique")
    op.drop_column("live_sessions", "sheet_code")
