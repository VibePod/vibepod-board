from sqlalchemy import func
from sqlmodel import Session, col, select

from vibepod_board.access import AccessContext, AdminAccess, assert_can_access_project
from vibepod_board.errors import Conflict
from vibepod_board.schemas import Project, ProjectListItem, now
from vibepod_board.services.common import (
    add_activity,
    assert_project_active,
    assert_title,
    new_id,
    normalize_project_key,
    project_from_row,
    require_project,
    transactional,
)
from vibepod_board.services.history import actor_for
from vibepod_board.services.open_reviews import promote_approved, validate_review_settings
from vibepod_board.services.references import resolve_project_id
from vibepod_board.tables import BoardCardRow, IdeaRow, ProjectRow

DEFAULT_PROJECT_KEY = "GEN"
DEFAULT_PROJECT_SUMMARY = "Default project for uncategorized work."


def list_projects(
    session: Session, access: AccessContext | None = None, archived: bool | None = False
) -> list[ProjectListItem]:
    """Active projects by default; `archived=True` lists only archived ones and `None` both.
    Each carries its task and card counts."""
    query = select(ProjectRow).order_by(col(ProjectRow.updated_at).desc(), col(ProjectRow.title))
    if archived is not None:
        archived_at = col(ProjectRow.archived_at)
        query = query.where(archived_at.is_not(None) if archived else archived_at.is_(None))
    if access is not None and not isinstance(access, AdminAccess):
        query = query.where(col(ProjectRow.id).in_(access.project_ids))
    rows = session.exec(query).all()
    ids = [row.id for row in rows]
    task_counts = _counts(session, IdeaRow, ids)
    card_counts = _counts(session, BoardCardRow, ids)
    return [
        ProjectListItem(
            **project_from_row(row).model_dump(),
            task_count=task_counts.get(row.id, 0),
            card_count=card_counts.get(row.id, 0),
        )
        for row in rows
    ]


def _counts(session: Session, table: type[IdeaRow] | type[BoardCardRow], ids: list[str]):
    if not ids:
        return {}
    rows = session.exec(
        select(table.project_id, func.count())
        .where(col(table.project_id).in_(ids))
        .group_by(table.project_id)
    ).all()
    return {project_id: count for project_id, count in rows}


def project_keys(session: Session, access: AccessContext | None = None) -> dict[str, str]:
    """The keys of the projects the caller may see, archived ones too, by project id."""
    query = select(ProjectRow.id, ProjectRow.key)
    if access is not None and not isinstance(access, AdminAccess):
        query = query.where(col(ProjectRow.id).in_(access.project_ids))
    return {project_id: key for project_id, key in session.exec(query).all()}


def archived_project_ids(session: Session) -> set[str]:
    return set(session.exec(select(ProjectRow.id).where(col(ProjectRow.archived_at).is_not(None))))


def _assert_key_available(session: Session, key: str, current_id: str | None = None) -> None:
    query = select(ProjectRow.id).where(ProjectRow.key == key)
    if current_id is not None:
        query = query.where(ProjectRow.id != current_id)
    if session.exec(query.limit(1)).first():
        raise Conflict(f"Project ID {key} is already used")


@transactional
def create_project(
    session: Session,
    key: str,
    title: str,
    summary: str | None = None,
    required_approvals: int | None = None,
    max_review_rounds: int | None = None,
    distinct_review_agents: bool | None = None,
) -> Project:
    assert_title(title, "Project")
    key = normalize_project_key(key)
    validate_review_settings(required_approvals, max_review_rounds)
    timestamp = now()
    _assert_key_available(session, key)
    row = ProjectRow(
        id=new_id(),
        key=key,
        title=title.strip(),
        summary=(summary or "").strip(),
        created_at=timestamp,
        updated_at=timestamp,
    )
    _apply_review_settings(row, required_approvals, max_review_rounds, distinct_review_agents)
    session.add(row)
    session.flush()
    add_activity(session, "project.created", f"Created project: {row.title}", timestamp)
    return project_from_row(row)


@transactional
def update_project(
    session: Session,
    project_id: str,
    key: str | None = None,
    title: str | None = None,
    summary: str | None = None,
    required_approvals: int | None = None,
    max_review_rounds: int | None = None,
) -> Project:
    row = require_project(session, project_id)
    assert_project_active(session, row.id)
    validate_review_settings(required_approvals, max_review_rounds)
    _apply_review_settings(row, required_approvals, max_review_rounds)
    timestamp = now()
    if required_approvals is not None:
        promote_approved(session, row.id, row.required_approvals, timestamp, None)
    if key is not None:
        key = normalize_project_key(key)
        _assert_key_available(session, key, row.id)
        row.key = key
    if title is not None:
        assert_title(title, "Project")
        row.title = title.strip()
    if summary is not None:
        row.summary = summary.strip()
    row.updated_at = timestamp
    session.flush()
    add_activity(session, "project.updated", f"Updated project: {row.title}", timestamp)
    return project_from_row(row)


def _apply_review_settings(
    row: ProjectRow,
    required_approvals: int | None,
    max_review_rounds: int | None,
    distinct_review_agents: bool | None = None,
) -> None:
    if required_approvals is not None:
        row.required_approvals = required_approvals
    if max_review_rounds is not None:
        row.max_review_rounds = max_review_rounds
    if distinct_review_agents is not None:
        row.distinct_review_agents = distinct_review_agents


@transactional
def update_project_settings(
    session: Session,
    access: AccessContext,
    project: str,
    required_approvals: int | None = None,
    max_review_rounds: int | None = None,
    distinct_review_agents: bool | None = None,
) -> Project:
    """Changes how review workers treat the project's tasks: the approvals a task needs for
    its head commit, and the rework verdicts in a row after which it is blocked. Unlike the
    rest of the project, any caller with access to the project may change them. A new
    requirement applies from the next verdict on, except that a task in Review whose head
    commit already has the approvals a lowered requirement asks for moves to PR ready now."""
    validate_review_settings(required_approvals, max_review_rounds)
    project_id = resolve_project_id(session, project)
    assert_can_access_project(access, project_id)
    row = session.exec(
        select(ProjectRow)
        .where(ProjectRow.id == project_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).one()
    assert_project_active(session, row.id)
    _apply_review_settings(row, required_approvals, max_review_rounds, distinct_review_agents)
    timestamp = now()
    if required_approvals is not None or distinct_review_agents is False:
        promote_approved(
            session, row.id, row.required_approvals, timestamp, actor_for(session, access)
        )
    row.updated_at = timestamp
    session.flush()
    add_activity(session, "project.updated", f"Updated review settings of {row.key}", timestamp)
    return project_from_row(row)


def next_available_project_key(used: set[str], preferred: str = "PRJ") -> str:
    if preferred not in used:
        return preferred
    alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    for length in (1, 2, 3):
        for candidate in _keys_of_length(alphabet, length):
            if candidate not in used:
                return candidate
    raise Conflict("No available project IDs")


def _keys_of_length(alphabet: str, length: int):
    if length == 1:
        yield from alphabet
        return
    for prefix in _keys_of_length(alphabet, length - 1):
        for letter in alphabet:
            yield prefix + letter


def resolve_project_id_for_create(session: Session, requested: str | None) -> str:
    """The requested project, else the oldest active one, else a new "General" project."""
    if requested is not None:
        return resolve_project_id(session, requested)

    oldest = session.exec(
        select(ProjectRow)
        .where(col(ProjectRow.archived_at).is_(None))
        .order_by(col(ProjectRow.created_at), col(ProjectRow.id))
        .limit(1)
    ).first()
    if oldest:
        return oldest.id

    timestamp = now()
    # Archived projects keep their keys.
    used = set(session.exec(select(ProjectRow.key)))
    row = ProjectRow(
        id=new_id(),
        key=next_available_project_key(used, DEFAULT_PROJECT_KEY),
        title="General",
        summary=DEFAULT_PROJECT_SUMMARY,
        created_at=timestamp,
        updated_at=timestamp,
    )
    session.add(row)
    session.flush()
    add_activity(session, "project.created", f"Created project: {row.title}", timestamp)
    return row.id
