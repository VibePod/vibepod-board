"""Who opened a task's GitHub issue.

- `ideas.github_issue_author`: the issue author's login.
- `ideas.github_issue_author_association`: their `author_association` on GitHub, such as
  OWNER, MEMBER, COLLABORATOR or NONE. Empty for tasks imported before this, until their
  next Pull.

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
    op.add_column("ideas", sa.Column("github_issue_author", sa.Text(), nullable=True))
    op.add_column(
        "ideas",
        sa.Column("github_issue_author_association", sa.Text(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("ideas", "github_issue_author_association")
    op.drop_column("ideas", "github_issue_author")
