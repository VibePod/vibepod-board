"""What the workflow of a project allows.

An `agents` project has the six columns of the automated flow and a refinement step: a task
gets its card when it is marked ready. A `simple` project is a plain board with To do, Doing
and Done, stored as `ready`, `in_progress` and `done`. Its tasks are on the board from the
start, and workers stay out of it.
"""

from sqlmodel import Session

from vibepod_board.enums import BOARD_COLUMNS, SIMPLE_COLUMNS, BoardColumn, Workflow
from vibepod_board.errors import Conflict
from vibepod_board.services.common import require_project
from vibepod_board.tables import ProjectRow

ALWAYS_ON_BOARD = (
    "Tasks of a simple project are always on the board; set the status to denied to drop one"
)


def columns_of(workflow: str) -> tuple[BoardColumn, ...]:
    return SIMPLE_COLUMNS if workflow == Workflow.SIMPLE else BOARD_COLUMNS


def is_simple(session: Session, project_id: str) -> bool:
    return require_project(session, project_id).workflow == Workflow.SIMPLE


def assert_column(session: Session, project_id: str, column: BoardColumn) -> None:
    project = require_project(session, project_id)
    allowed = columns_of(project.workflow)
    if column not in allowed:
        raise Conflict(
            f"{project.key} is a simple project: its cards are in {', '.join(allowed)}, "
            f"not in {BoardColumn(column).value}"
        )


def assert_automated(project: ProjectRow) -> None:
    """Refuses workers and claims in a simple project."""
    if project.workflow == Workflow.SIMPLE:
        raise Conflict(f"{project.key} is a simple project: workers can't work in it")
