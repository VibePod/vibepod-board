"""A personal plan per person.

- `plan_entries`: where a task is in somebody's plan: BIG 3, BIG 5, a week, or later. One
  row per person and task; the admin has no user row, so the owner is empty there.
- `plan_settings`: time zone, length and a known end of the planning period, and the
  personal project.

Revision ID: 0028
Revises: 0027
Create Date: 2027-01-01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0028"
down_revision: str | None = "0027"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

OWNER = sa.text("coalesce(owner_user_id, '')")


def upgrade() -> None:
    op.create_table(
        "plan_entries",
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column(
            "owner_user_id", sa.Text(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=True
        ),
        sa.Column(
            "idea_id", sa.Text(), sa.ForeignKey("ideas.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("slot", sa.Text(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=True),
        sa.Column("week_start", sa.Date(), nullable=True),
        sa.Column("rank", sa.Integer(), nullable=False, server_default=sa.text("0")),
        sa.Column("since", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("plan_entries_owner_task_key", "plan_entries", [OWNER, "idea_id"], unique=True)
    op.create_index(
        "plan_entries_owner_position_key",
        "plan_entries",
        [OWNER, "position"],
        unique=True,
        postgresql_where=sa.text("position is not null"),
    )
    op.create_index("plan_entries_idea_idx", "plan_entries", ["idea_id"])
    op.create_table(
        "plan_settings",
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column(
            "owner_user_id", sa.Text(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=True
        ),
        sa.Column("time_zone", sa.Text(), nullable=True),
        sa.Column("period_days", sa.Integer(), nullable=True),
        sa.Column("period_end", sa.Date(), nullable=True),
        sa.Column(
            "project_id",
            sa.Text(),
            sa.ForeignKey("projects.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("plan_settings_owner_key", "plan_settings", [OWNER], unique=True)


def downgrade() -> None:
    op.drop_table("plan_settings")
    op.drop_table("plan_entries")
