"""Switching a project between the agents and the simple workflow."""

from datetime import datetime

from sqlmodel import Session, select

from vibepod_board.access import AccessContext, assert_can_access_project
from vibepod_board.enums import BoardColumn, IdeaStatus, Workflow
from vibepod_board.errors import Conflict
from vibepod_board.schemas import Project, now
from vibepod_board.services.board import ensure_card
from vibepod_board.services.common import (
    add_activity,
    assert_project_active,
    project_from_row,
    transactional,
)
from vibepod_board.services.history import actor_for
from vibepod_board.services.open_reviews import end_open_reviews
from vibepod_board.services.project_archive import busy_reason
from vibepod_board.services.references import resolve_project_id
from vibepod_board.services.workers import WorkerTiming
from vibepod_board.tables import BoardCardRow, IdeaRow, ProjectRow

# Where the cards of the columns a simple project lacks go.
SIMPLE_COLUMN_FOR = {
    BoardColumn.PLANNED: BoardColumn.READY,
    BoardColumn.REVIEW: BoardColumn.IN_PROGRESS,
    BoardColumn.PR_READY: BoardColumn.IN_PROGRESS,
}


@transactional
def set_workflow(
    session: Session,
    access: AccessContext,
    project: str,
    workflow: Workflow,
    timing: WorkerTiming | None = None,
) -> Project:
    """Changes the workflow of a project. Going simple is refused while workers are
    connected or tasks are claimed or under review. It moves the cards of the columns that go
    away, clears what automation left on them, puts every open task on the board and takes
    the denied ones off. Going back changes no card, since the agents workflow has every
    column a simple one has."""
    project_id = resolve_project_id(session, project)
    assert_can_access_project(access, project_id)
    assert_project_active(session, project_id)
    row = session.exec(
        select(ProjectRow)
        .where(ProjectRow.id == project_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).one()
    workflow = Workflow(workflow)
    if row.workflow == workflow:
        return project_from_row(row)
    timestamp = now()
    actor = actor_for(session, access)
    if workflow == Workflow.SIMPLE:
        busy = busy_reason(session, row, timing or WorkerTiming())
        if busy:
            raise Conflict(f"Project {row.key} cannot become simple while {busy}; stop them first")
        _simplify(session, row, timestamp, actor)
    row.workflow = workflow
    row.updated_at = timestamp
    session.flush()
    add_activity(
        session,
        "project.updated",
        f"{actor} gave project {row.key} the {workflow.value} workflow",
        timestamp,
    )
    return project_from_row(row)


def _simplify(session: Session, project: ProjectRow, timestamp: datetime, actor: str) -> None:
    ideas = session.exec(
        select(IdeaRow).where(IdeaRow.project_id == project.id).with_for_update()
    ).all()
    by_id = {idea.id: idea for idea in ideas}
    cards = session.exec(
        select(BoardCardRow).where(BoardCardRow.project_id == project.id).with_for_update()
    ).all()
    for card in cards:
        idea = by_id.get(card.idea_id or "")
        column = SIMPLE_COLUMN_FOR.get(BoardColumn(card.column_name))
        # Claims and reviews that are still on record lapsed: a live one refuses the switch.
        if idea is not None:
            end_open_reviews(session, idea.id, timestamp, "the project became a simple one", actor)
            if idea.status == IdeaStatus.DENIED and card.archived_at is None:
                # A dropped task is off the board of a simple project.
                session.delete(card)
                continue
        if card.claimed_at is not None:
            card.claimed_at = None
            card.claim_expires_at = None
            card.assignee = None
            if idea is not None:
                idea.assignee = None
        if column is None:
            continue
        card.column_name = column
        card.attempts = 0
        card.blocked_at = None
        card.blocked_reason = None
        card.question = None
        card.review_rounds = 0
        card.updated_at = timestamp
    session.flush()
    with_card = {card.idea_id for card in cards}
    for idea in ideas:
        if idea.status == IdeaStatus.DENIED:
            continue
        if idea.status != IdeaStatus.READY:
            idea.status = IdeaStatus.READY
            idea.updated_at = timestamp
        if idea.id not in with_card:
            ensure_card(session, idea, timestamp)
    session.flush()
