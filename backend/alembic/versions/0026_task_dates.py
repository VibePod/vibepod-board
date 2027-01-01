"""Priority and dates on tasks, and when a card was done.

- `ideas.priority`: A, B or C, or nothing.
- `ideas.due_at`: when its owner wants to have it done.
- `ideas.closes_at`: the real deadline, after which it is too late.
- `board_cards.completed_at`: when the card came to done. Cards that are done already get
  the closest moment on record: when they were archived, else their last change.

Revision ID: 0026
Revises: 0025
Create Date: 2027-01-01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0026"
down_revision: str | None = "0025"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("ideas", sa.Column("priority", sa.Text(), nullable=True))
    op.add_column("ideas", sa.Column("due_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("ideas", sa.Column("closes_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column(
        "board_cards", sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.execute(
        "update board_cards set completed_at = coalesce(archived_at, updated_at) "
        "where column_name = 'done'"
    )


def downgrade() -> None:
    op.drop_column("board_cards", "completed_at")
    for column in ("closes_at", "due_at", "priority"):
        op.drop_column("ideas", column)
