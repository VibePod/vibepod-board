"""Signed-in browsers, kept in the database so that a restart signs nobody out.

`login_sessions` holds a hash of the cookie, never the cookie itself. `user_id` is empty for
the admin, and a user's sessions go with the user.

The numbers 0023 and 0024 are left to the migrations that other open changes add.

Revision ID: 0025
Revises: 0022
Create Date: 2027-01-01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0025"
down_revision: str | None = "0022"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "login_sessions",
        sa.Column("id_hash", sa.Text(), primary_key=True),
        sa.Column(
            "user_id", sa.Text(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=True
        ),
        sa.Column("username", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("login_sessions_user_idx", "login_sessions", ["user_id"])


def downgrade() -> None:
    op.drop_table("login_sessions")
