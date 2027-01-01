"""One task as its own page in the plan shows it: its place, its text and its notes."""

from sqlmodel import Session, col, select

from vibepod_board import permissions
from vibepod_board.access import AccessContext, TokenAccess
from vibepod_board.errors import NotFound
from vibepod_board.permissions import Area, Level, Requirement
from vibepod_board.schemas import PlanTaskPage
from vibepod_board.services.common import document_from_row
from vibepod_board.services.dependencies import decorate_idea
from vibepod_board.services.plan import describe
from vibepod_board.services.plan_writes import find_task
from vibepod_board.services.planner import planner_for
from vibepod_board.tables import DocumentRow


def task_page(session: Session, access: AccessContext, reference: str) -> PlanTaskPage:
    planner = planner_for(session, access)
    idea = find_task(session, access, planner, reference)
    shown = describe(session, planner, [idea.id])
    if not shown:
        raise NotFound(f"Task not found: {reference} was dropped")
    notes = []
    if _may_read_notes(access, idea.project_id):
        notes = session.exec(
            select(DocumentRow)
            .where(
                DocumentRow.project_id == idea.project_id,
                col(DocumentRow.linked_idea_ids).contains([idea.id]),
            )
            .order_by(col(DocumentRow.updated_at).desc())
        ).all()
    return PlanTaskPage(
        task=shown[0],
        idea=decorate_idea(session, idea),
        notes=[document_from_row(note) for note in notes],
    )


def _may_read_notes(access: AccessContext, project_id: str) -> bool:
    if not isinstance(access, TokenAccess):
        return True
    granted = access.permissions.get(project_id, {})
    return permissions.allows(granted, Requirement(Area.DOCUMENTS, Level.READ))
