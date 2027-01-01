"""Reading a personal plan: what somebody means to do now, this week and later, across all
their projects, and what they got done.

The plan only says *when*. What state a task is in stays on the board of its project, so
both are read together here and neither is copied into the other.
"""

from collections.abc import Collection, Iterable, Sequence
from datetime import datetime, timedelta

from sqlalchemy import Row, and_, func, or_
from sqlmodel import Session, col, select

from vibepod_board.access import AccessContext
from vibepod_board.enums import (
    BoardColumn,
    IdeaStatus,
    PlanNeed,
    PlanSlot,
    TaskEventKind,
    TaskState,
)
from vibepod_board.errors import BadRequest
from vibepod_board.graph import format_task_key
from vibepod_board.plan_calendar import PlanCalendar, Span
from vibepod_board.schemas import PersonalPlan, PlanDay, PlanPeriod, PlanSpan, PlanTask, TaskStep
from vibepod_board.services.planner import Planner, owned_by, planner_for
from vibepod_board.steps import parse_steps
from vibepod_board.tables import BoardCardRow, IdeaRow, PlanEntryRow, TaskEventRow

# How an entry for a week is stored; whether it is this week or the next follows from today.
WEEK = "week"
BIG3_NUMBERS = (1, 2, 3)
BIG5_LIMIT = 5
QUICK_LABEL = "quick"
COMING_UP_DAYS = 7

_DOING = {BoardColumn.IN_PROGRESS, BoardColumn.REVIEW, BoardColumn.PR_READY}
_CARD = col(BoardCardRow.id)
IS_OPEN = or_(
    _CARD.is_(None),
    and_(
        col(BoardCardRow.archived_at).is_(None),
        col(BoardCardRow.column_name) != BoardColumn.DONE,
    ),
)


def state_of(column: str | None) -> TaskState:
    if column == BoardColumn.DONE:
        return TaskState.DONE
    return TaskState.DOING if column in _DOING else TaskState.TODO


def slot_of(entry: PlanEntryRow, calendar: PlanCalendar) -> PlanSlot:
    if entry.slot != WEEK or entry.week_start is None:
        return PlanSlot(entry.slot)
    if entry.week_start < calendar.this_week.start:
        return PlanSlot.LEFT_OVER
    if entry.week_start <= calendar.this_week.end:
        return PlanSlot.THIS_WEEK
    return PlanSlot.NEXT_WEEK


def load_tasks(session: Session, project_ids: Collection[str], *conditions) -> dict[str, Row]:
    """Tasks with their card, by id and without their text. Denied ones are left out."""
    if not project_ids:
        return {}
    rows = session.exec(
        select(  # type: ignore[call-overload]
            IdeaRow.id,
            IdeaRow.project_id,
            IdeaRow.task_number,
            IdeaRow.title,
            IdeaRow.labels,
            IdeaRow.priority,
            IdeaRow.due_at,
            IdeaRow.closes_at,
            IdeaRow.assignee,
            IdeaRow.created_at,
            BoardCardRow.column_name,
            BoardCardRow.completed_at,
            BoardCardRow.claimed_at,
            BoardCardRow.question,
            BoardCardRow.github_pr_url,
            col(BoardCardRow.updated_at).label("card_updated_at"),
        )
        .outerjoin(BoardCardRow, col(BoardCardRow.idea_id) == IdeaRow.id)
        .where(
            col(IdeaRow.project_id).in_(project_ids),
            IdeaRow.status != IdeaStatus.DENIED,
            *conditions,
        )
        .order_by(col(BoardCardRow.created_at), _CARD)
    ).all()
    tasks: dict[str, Row] = {}
    for row in rows:
        # A task can have more than one card in an old board; the first one counts.
        tasks.setdefault(row.id, row)
    return tasks


def entries_of(session: Session, user_id: str | None, *conditions) -> list[PlanEntryRow]:
    return list(
        session.exec(
            select(PlanEntryRow)
            .where(owned_by(PlanEntryRow, user_id), *conditions)
            .order_by(col(PlanEntryRow.rank), col(PlanEntryRow.since), col(PlanEntryRow.id))
        )
    )


def open_entries(session: Session, planner: Planner, slot: PlanSlot) -> list[PlanEntryRow]:
    """What takes up room in a slot: its open tasks, also those a token may not read."""
    entries = entries_of(session, planner.user_id, PlanEntryRow.slot == slot)
    ids = [entry.idea_id for entry in entries]
    taken = load_tasks(session, planner.active, IS_OPEN, col(IdeaRow.id).in_(ids)) if ids else {}
    return [entry for entry in entries if entry.idea_id in taken]


def _steps(session: Session, idea_ids: Collection[str]) -> dict[str, list[TaskStep]]:
    if not idea_ids:
        return {}
    rows = session.exec(
        select(IdeaRow.id, IdeaRow.details).where(col(IdeaRow.id).in_(idea_ids))
    ).all()
    return {
        idea_id: [TaskStep(text=step.text, done=step.done) for step in parse_steps(details)]
        for idea_id, details in rows
    }


def _deadline(task: Row) -> datetime | None:
    """What makes a task come up: the day its owner wants it done, or the real deadline."""
    return min((moment for moment in (task.due_at, task.closes_at) if moment), default=None)


def _priority(task: PlanTask) -> str:
    return task.priority or "Z"


class _Reader:
    """Turns rows into the tasks of one plan."""

    def __init__(self, session: Session, planner: Planner, entries: Iterable[PlanEntryRow]):
        self.session = session
        self.planner = planner
        self.entries = {entry.idea_id: entry for entry in entries}

    def slot(self, task: Row) -> PlanSlot | None:
        entry = self.entries.get(task.id)
        if entry is not None:
            return slot_of(entry, self.planner.calendar)
        personal = self.planner.personal
        if personal is None or task.project_id != personal.id:
            return None
        # A task of the personal project cannot fall out of the plan. It waits in Later, and
        # one that was started on the board is being done now.
        state = state_of(task.column_name)
        if state == TaskState.DONE:
            return None
        return PlanSlot.THIS_WEEK if state == TaskState.DOING else PlanSlot.LATER

    def task(self, row: Row, **more) -> PlanTask:
        calendar = self.planner.calendar
        entry = self.entries.get(row.id)
        fields = {
            "slot": self.slot(row),
            "position": entry.position if entry else None,
            "since": calendar.day_of(entry.since if entry else row.created_at),
            **more,
        }
        return PlanTask(
            id=row.id,
            key=format_task_key(self.planner.projects[row.project_id].key, row.task_number),
            project_id=row.project_id,
            title=row.title,
            state=state_of(row.column_name),
            column=row.column_name,
            labels=row.labels,
            priority=row.priority,
            due_at=row.due_at,
            closes_at=row.closes_at,
            completed_at=row.completed_at,
            assignee=row.assignee,
            **fields,
        )


def describe(session: Session, planner: Planner, idea_ids: Sequence[str]) -> list[PlanTask]:
    """The given tasks as the plan shows them, in the same order."""
    ids = list(dict.fromkeys(idea_ids))
    rows = load_tasks(session, planner.visible, col(IdeaRow.id).in_(ids))
    entries = entries_of(session, planner.user_id, col(PlanEntryRow.idea_id).in_(ids))
    reader = _Reader(session, planner, entries)
    return [reader.task(rows[idea_id]) for idea_id in ids if idea_id in rows]


def _needs_you(reader: _Reader, tasks: Iterable[Row]) -> list[PlanTask]:
    """Approved work that waits for its pull request, and questions of workers."""
    needs: dict[str, tuple[Row, PlanNeed]] = {}
    for task in tasks:
        if task.question:
            needs[task.id] = (task, PlanNeed.ANSWER)
        elif task.column_name == BoardColumn.PR_READY and not task.github_pr_url:
            needs[task.id] = (task, PlanNeed.PULL_REQUEST)
    if not needs:
        return []
    approved = dict(
        reader.session.exec(
            select(TaskEventRow.idea_id, func.max(TaskEventRow.created_at))
            .where(
                col(TaskEventRow.idea_id).in_(needs),
                TaskEventRow.kind == TaskEventKind.APPROVED,
            )
            .group_by(TaskEventRow.idea_id)
        ).all()
    )
    shown = []
    for idea_id, (task, need) in needs.items():
        began = task.card_updated_at
        if need == PlanNeed.PULL_REQUEST:
            began = approved.get(idea_id, began)
        since = reader.planner.calendar.day_of(began)
        shown.append(reader.task(task, need=need, question=task.question, since=since))
    return sorted(shown, key=lambda task: task.since)


def finished_on(calendar: PlanCalendar, span: Span):
    """Done on one of the days, where the planner lives."""
    completed = col(BoardCardRow.completed_at)
    return and_(
        completed >= calendar.start_of(span.start),
        completed < calendar.start_of(span.end + timedelta(days=1)),
    )


def _span(span: Span) -> PlanSpan:
    return PlanSpan(start=span.start, end=span.end)


def personal_plan(session: Session, access: AccessContext) -> PersonalPlan:
    planner = planner_for(session, access)
    calendar = planner.calendar
    today = Span(calendar.today, calendar.today)
    readable = planner.visible & set(planner.active)
    rows = load_tasks(session, readable, or_(IS_OPEN, finished_on(calendar, today)))
    reader = _Reader(session, planner, entries_of(session, planner.user_id))
    open_rows = [row for row in rows.values() if state_of(row.column_name) != TaskState.DONE]

    slots: dict[PlanSlot, list[PlanTask]] = {slot: [] for slot in PlanSlot}
    # In the order of the entries, and after them the tasks that have none.
    order = {idea_id: index for index, idea_id in enumerate(reader.entries)}
    for row in sorted(open_rows, key=lambda row: order.get(row.id, len(order))):
        slot = reader.slot(row)
        if slot not in (None, PlanSlot.BIG3):
            slots[slot].append(reader.task(row))

    holders = open_entries(session, planner, PlanSlot.BIG3)
    held = {entry.position: entry.idea_id for entry in holders}
    shown = {
        entry.position: rows[entry.idea_id]
        for entry in reader.entries.values()
        if entry.slot == PlanSlot.BIG3 and entry.idea_id in rows
    }
    steps = _steps(session, [row.id for row in shown.values()])
    big3 = [reader.task(shown[n], steps=steps[shown[n].id]) for n in BIG3_NUMBERS if n in shown]

    needs_you = _needs_you(reader, open_rows)
    aside = {task.id for task in (*big3, *needs_you)}
    in_big3 = {task.id for task in big3}
    horizon = calendar.start_of(calendar.today + timedelta(days=COMING_UP_DAYS + 1))
    coming_up = [(at, row) for row in open_rows if (at := _deadline(row)) and at < horizon]
    doing = [
        reader.task(row)
        for row in open_rows
        # A claimed task is being worked on by an agent, not by the planner.
        if state_of(row.column_name) == TaskState.DOING and row.claimed_at is None
        if row.id not in aside and reader.slot(row) is not None
    ]
    quick = [
        reader.task(row)
        for row in open_rows
        if any(label.lower() == QUICK_LABEL for label in row.labels)
        if state_of(row.column_name) == TaskState.TODO and row.id not in in_big3
    ]
    return PersonalPlan(
        settings=planner.settings,
        today=calendar.today,
        period=_span(calendar.period()),
        week=_span(calendar.this_week),
        following_week=_span(calendar.next_week),
        done_today=len(rows) - len(open_rows),
        done_in_period=len(
            load_tasks(session, planner.visible, finished_on(calendar, calendar.period()))
        ),
        big3=big3,
        free_big3=[n for n in BIG3_NUMBERS if n not in held],
        hidden_big3=[n for n in BIG3_NUMBERS if n in held and held[n] not in rows],
        big5=slots[PlanSlot.BIG5],
        this_week=slots[PlanSlot.THIS_WEEK],
        next_week=slots[PlanSlot.NEXT_WEEK],
        left_over=sorted(slots[PlanSlot.LEFT_OVER], key=lambda task: task.since),
        later=_later(slots[PlanSlot.LATER]),
        doing=doing,
        needs_you=needs_you,
        coming_up=[
            reader.task(row)
            for _, row in sorted(coming_up, key=lambda pair: pair[0])
            if row.id not in in_big3
        ],
        quick=sorted(quick, key=lambda task: task.since),
    )


def _later(tasks: list[PlanTask]) -> list[PlanTask]:
    """What has a date comes first, by date; then by priority, the newest first."""
    dated = [task for task in tasks if task.due_at or task.closes_at]
    dated.sort(key=lambda task: min(at for at in (task.due_at, task.closes_at) if at))
    undated = [task for task in tasks if not (task.due_at or task.closes_at)]
    undated.sort(key=lambda task: task.since, reverse=True)
    undated.sort(key=_priority)
    return dated + undated


def plan_period(session: Session, access: AccessContext, offset: int = 0) -> PlanPeriod:
    """What was finished in a period. Work in a project that was archived since still counts."""
    if offset > 0:
        raise BadRequest("The period has not begun; 0 is the current one and -1 the one before")
    planner = planner_for(session, access)
    calendar = planner.calendar
    try:
        span = calendar.period(offset)
    except OverflowError as error:
        raise BadRequest(f"There is no period {offset}") from error
    rows = load_tasks(session, planner.visible, finished_on(calendar, span))
    entries = entries_of(session, planner.user_id)
    reader = _Reader(session, planner, entries)
    days: dict = {}
    for row in sorted(rows.values(), key=lambda row: row.completed_at, reverse=True):
        days.setdefault(calendar.day_of(row.completed_at), []).append(reader.task(row))
    left_over = None
    if offset == 0:
        ids = [entry.idea_id for entry in entries if slot_of(entry, calendar) == PlanSlot.LEFT_OVER]
        readable = planner.visible & set(planner.active)
        waiting = load_tasks(session, readable, IS_OPEN, col(IdeaRow.id).in_(ids))
        left_over = sorted(
            (reader.task(row) for row in waiting.values()), key=lambda task: task.since
        )
    earlier = session.exec(
        select(BoardCardRow.id)
        .where(
            col(BoardCardRow.project_id).in_(planner.visible),
            col(BoardCardRow.completed_at) < calendar.start_of(span.start),
        )
        .limit(1)
    ).first()
    return PlanPeriod(
        period=_span(span),
        offset=offset,
        done=len(rows),
        days=[PlanDay(date=day, items=items) for day, items in days.items()],
        left_over=left_over,
        has_earlier=earlier is not None,
    )
