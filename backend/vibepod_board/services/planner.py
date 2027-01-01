"""Who plans: whose plan a caller works on, how that person plans, and which projects count.

The plan belongs to a person. The admin and a user work on their own, and a token works on
the plan of whoever owns it, as far as its projects reach.
"""

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date

from sqlalchemy.dialects.postgresql import insert
from sqlmodel import Session, col, select

from vibepod_board.access import (
    AccessContext,
    AdminAccess,
    TokenAccess,
    UserAccess,
    assert_can_access_project,
)
from vibepod_board.errors import Conflict, Forbidden
from vibepod_board.plan_calendar import (
    DEFAULT_PERIOD_DAYS,
    DEFAULT_PERIOD_END,
    PlanCalendar,
    assert_period_days,
    plan_calendar,
    zone_named,
)
from vibepod_board.schemas import PlanSettings, ProjectRef, now
from vibepod_board.services.common import new_id, normalize_optional_text, transactional
from vibepod_board.services.references import resolve_project_id
from vibepod_board.tables import ApiTokenRow, PlanSettingsRow, ProjectRow, UserProjectRow

# The first number a task of a personal project can have. 1 to 3 are the numbers of the
# BIG 3, so "2 is done" must not be able to mean a task of the project.
LAST_RESERVED_NUMBER = 10


@dataclass(frozen=True)
class Planner:
    # The user whose plan it is; None for the admin.
    user_id: str | None
    settings: PlanSettings
    calendar: PlanCalendar
    # Every project that counts in the plan, by id: those the person may open, without the
    # personal projects of other people.
    projects: Mapping[str, ProjectRow]
    # Those of them the caller may read. A token can cover fewer projects than its owner.
    visible: frozenset[str]
    # The personal project, also when the caller may not read it.
    personal_id: str | None = None

    @property
    def active(self) -> list[str]:
        """The projects whose tasks can be planned: an archived project is read-only."""
        return [id for id, project in self.projects.items() if project.archived_at is None]

    @property
    def personal(self) -> ProjectRow | None:
        """The personal project, while the caller can work in it."""
        project = self.projects.get(self.personal_id or "")
        if project is None or project.archived_at is not None or project.id not in self.visible:
            return None
        return project


def plan_owner(session: Session, access: AccessContext) -> str | None:
    if isinstance(access, UserAccess):
        return access.user_id
    if isinstance(access, TokenAccess):
        token = session.get(ApiTokenRow, access.token_id)
        if token is None:
            raise Forbidden("This token belongs to nobody, so it has no plan")
        return token.owner_user_id
    return None


def owned_by(table, user_id: str | None):
    """The rows of one planner. The admin's carry no user."""
    column = col(table.owner_user_id)
    return column.is_(None) if user_id is None else column == user_id


def _settings_row(session: Session, user_id: str | None, lock: bool = False):
    query = select(PlanSettingsRow).where(owned_by(PlanSettingsRow, user_id))
    if lock:
        query = query.with_for_update().execution_options(populate_existing=True)
    return session.exec(query).first()


def _projects(session: Session, user_id: str | None, personal: str | None) -> dict[str, ProjectRow]:
    query = select(ProjectRow).order_by(col(ProjectRow.key))
    if user_id is not None:
        assigned = select(UserProjectRow.project_id).where(UserProjectRow.user_id == user_id)
        query = query.where(col(ProjectRow.id).in_(assigned))
    of_others = set(
        session.exec(
            select(PlanSettingsRow.project_id).where(
                col(PlanSettingsRow.project_id).is_not(None),
                # The admin's row has no user, which a plain comparison would not count as
                # somebody else's.
                col(PlanSettingsRow.owner_user_id).is_distinct_from(user_id),
            )
        )
    ) - {personal}
    return {row.id: row for row in session.exec(query) if row.id not in of_others}


def planner_for(session: Session, access: AccessContext) -> Planner:
    user_id = plan_owner(session, access)
    row = _settings_row(session, user_id)
    projects = _projects(session, user_id, row.project_id if row else None)
    visible = frozenset(projects)
    if not isinstance(access, AdminAccess):
        visible &= frozenset(access.project_ids)
    personal = projects.get(row.project_id or "") if row else None
    shown = personal is not None and personal.id in visible
    settings = PlanSettings(
        time_zone=row.time_zone if row else None,
        period_days=(row.period_days if row else None) or DEFAULT_PERIOD_DAYS,
        period_end=(row.period_end if row else None) or DEFAULT_PERIOD_END,
        project=ProjectRef.model_validate(personal, from_attributes=True) if shown else None,
    )
    return Planner(
        user_id=user_id,
        settings=settings,
        calendar=plan_calendar(
            now(), settings.time_zone, settings.period_days, settings.period_end
        ),
        projects=projects,
        visible=visible,
        personal_id=personal.id if personal else None,
    )


def hold_plan(session: Session, user_id: str | None) -> PlanSettingsRow:
    """Holds the person's plan until the transaction ends, so that two writes to it happen
    one after the other. The settings row stands for the plan; the first write makes it."""
    timestamp = now()
    session.execute(
        insert(PlanSettingsRow)
        .values(id=new_id(), owner_user_id=user_id, created_at=timestamp, updated_at=timestamp)
        .on_conflict_do_nothing()
    )
    row = _settings_row(session, user_id, lock=True)
    assert row is not None
    return row


@transactional
def update_settings(
    session: Session,
    access: AdminAccess | UserAccess,
    time_zone: str | None = None,
    period_days: int | None = None,
    period_end: date | None = None,
    project: str | None = None,
) -> PlanSettings:
    """Changes what is given. An empty `project` means no personal project."""
    row = hold_plan(session, plan_owner(session, access))
    if time_zone is not None:
        row.time_zone = normalize_optional_text(time_zone)
        zone_named(row.time_zone)
    if period_days is not None:
        row.period_days = assert_period_days(period_days)
    if period_end is not None:
        row.period_end = period_end
    if project is not None:
        row.project_id = _personal_project(session, access, project)
    row.updated_at = now()
    session.flush()
    return planner_for(session, access).settings


def _personal_project(
    session: Session, access: AdminAccess | UserAccess, reference: str
) -> str | None:
    if not reference.strip():
        return None
    project_id = resolve_project_id(session, reference)
    assert_can_access_project(access, project_id)
    project = session.exec(
        select(ProjectRow)
        .where(ProjectRow.id == project_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).one()
    if project.archived_at is not None:
        raise Conflict(f"Project {project.key} is archived")
    if project.last_task_number < 3:
        project.last_task_number = LAST_RESERVED_NUMBER
    return project.id
