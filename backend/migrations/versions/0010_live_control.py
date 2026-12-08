from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0010"
down_revision: str | Sequence[str] | None = "0009"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

NEW_CODE = "replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')"


def upgrade() -> None:
    op.add_column(
        "live_sessions",
        sa.Column("join_code", sa.Text(), nullable=False, server_default=sa.text(NEW_CODE)),
    )
    op.create_unique_constraint("live_sessions_join_code_key", "live_sessions", ["join_code"])
    op.add_column(
        "live_sessions",
        sa.Column(
            "controls",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
    )


def downgrade() -> None:
    op.drop_column("live_sessions", "controls")
    op.drop_constraint("live_sessions_join_code_key", "live_sessions", type_="unique")
    op.drop_column("live_sessions", "join_code")
