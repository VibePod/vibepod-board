"""A workflow per project.

`projects.workflow` is `agents`, which is how every project worked until now, or `simple`
for a board with To do, Doing and Done.

Revision ID: 0027
Revises: 0026
Create Date: 2027-01-01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0027"
down_revision: str | None = "0026"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "projects",
        sa.Column("workflow", sa.Text(), nullable=False, server_default=sa.text("'agents'")),
    )


def downgrade() -> None:
    op.drop_column("projects", "workflow")
