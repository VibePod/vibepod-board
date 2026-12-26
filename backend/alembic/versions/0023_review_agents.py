"""Which agent gave a review, and whether a project counts approvals only from other agents.

- `task_reviews.agent`: the reviewing worker's agent, such as claude. Empty for reviews
  from before this.
- `projects.distinct_review_agents`: count an approval only from a reviewer whose agent
  differs from the one that implemented the task. False for existing projects, which keep
  their behavior; new projects turn it on.

Revision ID: 0023
Revises: 0022
Create Date: 2026-12-26
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0023"
down_revision: str | None = "0022"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("task_reviews", sa.Column("agent", sa.Text(), nullable=True))
    op.add_column(
        "projects",
        sa.Column(
            "distinct_review_agents",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )


def downgrade() -> None:
    op.drop_column("projects", "distinct_review_agents")
    op.drop_column("task_reviews", "agent")
