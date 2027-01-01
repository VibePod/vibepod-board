"""Writing a personal plan: giving a task its place, saying how far it is, and adding one.

Each call is one transaction over several tasks, because a check-in names several at once:
"3 is done, 7 is in progress". A plan is private to its owner, so planning leaves no trace in
the activity log or in the history of a task. Starting and finishing one does, as always.
"""

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, time
from typing import Any

from sqlalchemy import delete, func, or_
from sqlmodel import Session, col, select

from vibepod_board.access import AccessContext, assert_can_access_project, assert_permitted
from vibepod_board.enums import BoardColumn, IdeaStatus, PlanSlot, TaskState
from vibepod_board.errors import BadRequest, BoardError, Conflict, Forbidden, NotFound
from vibepod_board.graph import format_task_key
from vibepod_board.permissions import Area, Level, Requirement
from vibepod_board.plan_calendar import Span
from vibepod_board.schemas import PlanTask, now
from vibepod_board.services.board import apply_card_update, batch_error, check_batch_size
from vibepod_board.services.common import (
    add_activity,
    assert_project_active,
    assert_title,
    new_id,
    require_idea,
    transactional,
)
from vibepod_board.services.ideas import add_idea, apply_idea_update
from vibepod_board.services.plan import (
    BIG3_NUMBERS,
    BIG5_LIMIT,
    IS_OPEN,
    WEEK,
    describe,
    entries_of,
    finished_on,
    load_tasks,
    open_entries,
    slot_of,
    state_of,
)
from vibepod_board.services.planner import (
    Planner,
    hold_plan,
    owned_by,
    plan_owner,
    planner_for,
)
from vibepod_board.services.references import (
    TaskNumber,
    parse_task_reference,
    require_idea_ref,
    resolve_project_id,
)
from vibepod_board.tables import BoardCardRow, IdeaRow, PlanEntryRow

# Takes a task out of the plan.
NO_SLOT = "none"
LIMITS = {PlanSlot.BIG3: len(BIG3_NUMBERS), PlanSlot.BIG5: BIG5_LIMIT}
SLOT_NAMES = {PlanSlot.BIG3: "BIG 3", PlanSlot.BIG5: "BIG 5"}
# Columns only the automated flow has; a card gets there when an agent is through with it.
AUTOMATED = {BoardColumn.REVIEW, BoardColumn.PR_READY}
# What a plain date means: a deadline is the end of that day, and work that is logged
# afterwards was done in the middle of it.
END_OF_DAY = time(23, 59)
MIDDAY = time(12)


def _key(planner: Planner, idea: IdeaRow) -> str:
    return format_task_key(planner.projects[idea.project_id].key, idea.task_number)


def _numbered(session: Session, planner: Planner, number: int) -> IdeaRow:
    """The BIG 3 task with this number. One that was finished keeps it for the day."""
    calendar = planner.calendar
    entry = next(iter(entries_of(session, planner.user_id, PlanEntryRow.position == number)), None)
    if entry is not None:
        today = finished_on(calendar, Span(calendar.today, calendar.today))
        held = load_tasks(
            session, planner.active, col(IdeaRow.id) == entry.idea_id, or_(IS_OPEN, today)
        )
        if held:
            return require_idea(session, entry.idea_id)
    raise NotFound(f"There is no task {number} in BIG 3")


def find_task(session: Session, access: AccessContext, planner: Planner, reference: str) -> IdeaRow:
    """The task a caller names. 1 to 3 are the BIG 3, any other bare number is a task of the
    personal project, and everything else is an id or a key such as `VP-236`."""
    value = reference.strip().removeprefix("#")
    parsed = parse_task_reference(value)
    if isinstance(parsed, TaskNumber) and parsed.task_number in BIG3_NUMBERS:
        idea = _numbered(session, planner, parsed.task_number)
    else:
        if isinstance(parsed, TaskNumber) and planner.personal is not None:
            value = format_task_key(planner.personal.key, parsed.task_number)
        idea = require_idea_ref(session, access, value)
    assert_can_access_project(access, idea.project_id)
    if idea.project_id not in planner.projects:
        raise Conflict("The task is in the personal project of somebody else")
    return idea


def _card(session: Session, idea: IdeaRow) -> BoardCardRow | None:
    return session.exec(
        select(BoardCardRow)
        .where(BoardCardRow.idea_id == idea.id)
        .order_by(col(BoardCardRow.created_at), col(BoardCardRow.id))
    ).first()


def entry_for(session: Session, planner: Planner, idea_id: str) -> PlanEntryRow | None:
    found = entries_of(session, planner.user_id, PlanEntryRow.idea_id == idea_id)
    return found[0] if found else None


def _put(
    session: Session,
    planner: Planner,
    idea_id: str,
    slot: PlanSlot,
    timestamp: datetime,
    position: int | None = None,
) -> None:
    """Writes the place of a task, at the end of its slot."""
    calendar = planner.calendar
    weeks = {
        PlanSlot.THIS_WEEK: calendar.this_week.start,
        PlanSlot.NEXT_WEEK: calendar.next_week.start,
    }
    stored = WEEK if slot in weeks else slot.value
    entry = entry_for(session, planner, idea_id)
    last = session.exec(
        select(func.max(PlanEntryRow.rank)).where(
            owned_by(PlanEntryRow, planner.user_id), PlanEntryRow.slot == stored
        )
    ).one()
    rank = 0 if last is None else last + 1
    if entry is None:
        entry = PlanEntryRow(
            id=new_id(),
            owner_user_id=planner.user_id,
            idea_id=idea_id,
            slot=stored,
            since=timestamp,
            created_at=timestamp,
            updated_at=timestamp,
        )
        session.add(entry)
    elif entry.slot != stored or slot == PlanSlot.LATER:
        # Moving from week to week keeps the day, so a task that is put off again and again
        # shows how long it has waited. Putting a task in Later once more means keeping it.
        entry.since = timestamp
    entry.slot = stored
    entry.week_start = weeks.get(slot)
    entry.position = position
    entry.rank = rank
    entry.updated_at = timestamp
    session.flush()


def _drop_entry(session: Session, planner: Planner, *conditions) -> None:
    session.execute(
        delete(PlanEntryRow).where(owned_by(PlanEntryRow, planner.user_id), *conditions)
    )


def _named(planner: Planner, session: Session, entry: PlanEntryRow) -> str:
    """A task that holds a place, for a refusal to name. One in a project the caller may not
    read keeps its name to itself."""
    idea = session.get(IdeaRow, entry.idea_id)
    number = f"{entry.position}: " if entry.position else ""
    if idea is None or idea.project_id not in planner.visible:
        return f"{number}a task this token may not read"
    return f"{number}{_key(planner, idea)} {idea.title}"


def place_task(
    session: Session,
    planner: Planner,
    idea: IdeaRow,
    slot: str,
    position: int | None,
    replace: IdeaRow | None,
    timestamp: datetime,
) -> None:
    """Gives a task its place, without a transaction of its own."""
    if slot == NO_SLOT:
        _drop_entry(session, planner, PlanEntryRow.idea_id == idea.id)
        return
    wanted = PlanSlot(slot)
    if wanted == PlanSlot.LEFT_OVER:
        raise BadRequest("A task is left over when its week ends; plan it for this_week instead")
    if position is not None and wanted != PlanSlot.BIG3:
        raise BadRequest("Only BIG 3 has numbers")
    if position is not None and position not in BIG3_NUMBERS:
        raise BadRequest("A number in BIG 3 is 1, 2 or 3")
    if replace is not None and wanted not in LIMITS:
        raise BadRequest("Only BIG 3 and BIG 5 can be full, so only they need `replace`")
    assert_project_active(session, idea.project_id)
    key = _key(planner, idea)
    if idea.status == IdeaStatus.DENIED:
        raise Conflict(f"{key} was dropped; set its state to todo first")
    card = _card(session, idea)
    if card is not None and (card.archived_at or card.column_name == BoardColumn.DONE):
        raise Conflict(f"{key} is done; set its state to todo first")
    if wanted not in LIMITS:
        _put(session, planner, idea.id, wanted, timestamp)
        return

    name = SLOT_NAMES[wanted]
    holders = {entry.idea_id: entry for entry in open_entries(session, planner, wanted)}
    if replace is not None:
        if replace.id not in holders or replace.id == idea.id:
            raise Conflict(f"{_key(planner, replace)} can't be replaced: it is not in {name}")
        if position is None:
            position = holders[replace.id].position
        del holders[replace.id]
        _put(session, planner, replace.id, PlanSlot.THIS_WEEK, timestamp)
    mine = holders.pop(idea.id, None)
    if mine is None and len(holders) >= LIMITS[wanted]:
        full = ", ".join(_named(planner, session, entry) for entry in holders.values())
        raise Conflict(
            f"{name} is full ({full}). Name the one that goes back to this week in `replace`, "
            "or finish one first"
        )
    if wanted == PlanSlot.BIG5:
        _put(session, planner, idea.id, wanted, timestamp)
        return

    taken = {entry.position: entry for entry in holders.values()}
    if position is None:
        position = mine.position if mine else next(n for n in BIG3_NUMBERS if n not in taken)
    if position in taken:
        if mine is None:
            raise Conflict(
                f"BIG 3 has a task there already ({_named(planner, session, taken[position])}); "
                "name it in `replace` to swap it out"
            )
        other, number = taken[position], mine.position
        # A number belongs to one task, so both let go of theirs before they trade.
        mine.position = None
        other.position = None
        session.flush()
        other.position = number
        session.flush()
    # A number that looks free can still belong to a task that is done or out of reach.
    _drop_entry(
        session,
        planner,
        PlanEntryRow.position == position,
        PlanEntryRow.idea_id != idea.id,
    )
    _put(session, planner, idea.id, wanted, timestamp, position)


def _set_state(
    session: Session,
    access: AccessContext,
    planner: Planner,
    idea: IdeaRow,
    state: TaskState,
    completed_at: str | datetime | None,
    timestamp: datetime,
) -> BoardColumn | None:
    """Moves the task's card, and returns its new column if it has one. Starting a task that
    is not planned for now puts it in this week, so that it shows where one looks for it."""
    completed = planner.calendar.moment(completed_at, "completedAt", MIDDAY)
    if completed is not None and state != TaskState.DONE:
        raise BadRequest("Only a task that is done has a completion date")
    if completed is not None and planner.calendar.day_of(completed) == planner.calendar.today:
        # A plain date of today means noon, which may be still to come.
        completed = min(completed, timestamp)
    card = _card(session, idea)
    if card is None or idea.status == IdeaStatus.DENIED:
        # Not on the board yet, or dropped and wanted again after all.
        assert_permitted(access, idea.project_id, Requirement(Area.TASKS, Level.WRITE))
        apply_idea_update(
            session, access, idea.id, timestamp, status=IdeaStatus.READY, on_board=True
        )
        card = _card(session, idea)
        assert card is not None
    previous = state_of(card.column_name)
    changes: dict[str, Any] = {}
    if state == TaskState.DONE:
        if previous != TaskState.DONE:
            changes["column"] = BoardColumn.DONE
        if completed is not None:
            changes["completed_at"] = completed
    elif previous != state:
        # Pausing means "I am not working on it now". It must not stop an agent, nor throw
        # away the review of what one handed over.
        if state == TaskState.TODO and card.claimed_at is not None:
            raise Conflict(
                f"{_key(planner, idea)} is being worked on by {card.assignee}; cancel the run "
                "on the board of its project to stop it"
            )
        if state == TaskState.TODO and card.column_name in AUTOMATED:
            where = BoardColumn(card.column_name).value.replace("_", " ")
            raise Conflict(
                f"{_key(planner, idea)} is in {where}; move it on the board of its project "
                "if it has to go back"
            )
        doing = state == TaskState.DOING
        changes["column"] = BoardColumn.IN_PROGRESS if doing else BoardColumn.READY
    if changes:
        assert_permitted(access, idea.project_id, Requirement(Area.BOARD, Level.WRITE))
        apply_card_update(session, access, idea.id, timestamp, **changes)
    if state != TaskState.DONE:
        entry = entry_for(session, planner, idea.id)
        slot = slot_of(entry, planner.calendar) if entry else None
        # Pausing or reopening a task must not make it vanish.
        begun = slot is None and previous != TaskState.TODO
        waiting = state == TaskState.DOING and slot in (
            None,
            PlanSlot.LATER,
            PlanSlot.NEXT_WEEK,
            PlanSlot.LEFT_OVER,
        )
        if begun or waiting:
            _put(session, planner, idea.id, PlanSlot.THIS_WEEK, timestamp)
    return changes.get("column")


def _each[T, R](items: Sequence[T], name: Callable[[T], str], write: Callable[[T], R]) -> list[R]:
    """Runs one write after the other. A refusal says which item it is about when there is
    more than one."""
    check_batch_size(items)
    written = []
    for index, item in enumerate(items):
        try:
            written.append(write(item))
        except BoardError as error:
            if len(items) == 1:
                raise
            raise batch_error(index, name(item), error) from error
    return written


def _begin(session: Session, access: AccessContext) -> Planner:
    """The planner, whose plan nobody else changes until this write is over."""
    hold_plan(session, plan_owner(session, access))
    return planner_for(session, access)


@dataclass(frozen=True)
class _Named:
    """An item with the tasks it names. All names of a call are read before anything is
    written: \"1 and 2 are done\" means the tasks that have these numbers now, whatever the
    first write does to them."""

    item: Mapping[str, Any]
    idea: IdeaRow
    replace: IdeaRow | None


def _read_names(
    session: Session, access: AccessContext, planner: Planner, items: Sequence[Mapping[str, Any]]
) -> list[_Named]:
    def read(item: Mapping[str, Any]) -> _Named:
        replace = item.get("replace")
        return _Named(
            item,
            find_task(session, access, planner, item["task"]),
            find_task(session, access, planner, replace) if replace else None,
        )

    return _each(items, lambda item: item["task"], read)


@transactional
def plan_tasks(
    session: Session, access: AccessContext, items: Sequence[Mapping[str, Any]]
) -> list[PlanTask]:
    """Gives each task its place: `task`, `slot`, and for BIG 3 and BIG 5 a `position` or the
    task to `replace`. In a week and in Later the order is the one the tasks are given in."""
    planner = _begin(session, access)
    timestamp = now()

    def write(named: _Named) -> str:
        item = named.item
        place_task(
            session,
            planner,
            named.idea,
            item["slot"],
            item.get("position"),
            named.replace,
            timestamp,
        )
        return named.idea.id

    names = _read_names(session, access, planner, items)
    return describe(session, planner, _each(names, lambda named: named.item["task"], write))


@transactional
def set_task_states(
    session: Session, access: AccessContext, items: Sequence[Mapping[str, Any]]
) -> list[PlanTask]:
    """Says how far tasks are: `task`, `state`, and for a done one when it was `completed_at`."""
    planner = _begin(session, access)
    timestamp = now()
    moved: list[str] = []

    def write(named: _Named) -> str:
        assert_project_active(session, named.idea.project_id)
        column = _set_state(
            session,
            access,
            planner,
            named.idea,
            TaskState(named.item["state"]),
            named.item.get("completed_at"),
            timestamp,
        )
        if column is not None:
            moved.append(f"Moved card to {column.value}: {named.idea.title}")
        return named.idea.id

    names = _read_names(session, access, planner, items)
    written = _each(names, lambda named: named.item["task"], write)
    if moved:
        # One activity row, because every insert also prunes the activity table.
        message = moved[0] if len(moved) == 1 else f"Moved {len(moved)} of {len(names)} cards"
        add_activity(session, "board.moved", message, timestamp)
    return describe(session, planner, written)


def project_for(
    session: Session, access: AccessContext, planner: Planner, reference: str | None
) -> str:
    if reference:
        project_id = resolve_project_id(session, reference)
        assert_can_access_project(access, project_id)
        if project_id not in planner.projects:
            raise Conflict("That is the personal project of somebody else")
        return project_id
    if planner.personal is not None:
        return planner.personal.id
    if planner.personal_id is not None and planner.personal_id not in planner.visible:
        raise Forbidden(
            "Your personal project is not among this token's projects. Add it under API "
            "Tokens, or name another project"
        )
    raise BadRequest("Name a project, or choose your personal project in the plan settings first")


@transactional
def add_tasks(
    session: Session, access: AccessContext, items: Sequence[Mapping[str, Any]]
) -> list[PlanTask]:
    """Adds tasks with their place in the plan, which is this week unless it is given, or
    tasks that are done already."""
    planner = _begin(session, access)
    timestamp = now()

    def write(item: Mapping[str, Any]) -> str:
        assert_title(item["title"], "Task")
        state = TaskState(item.get("state") or TaskState.TODO)
        slot = item.get("slot")
        if state == TaskState.DONE and slot is not None:
            raise BadRequest("A task that is done already has no place in the plan")
        calendar = planner.calendar
        idea = add_idea(
            session,
            access,
            item["title"],
            project_id=project_for(session, access, planner, item.get("project")),
            details=item.get("details"),
            labels=item.get("labels"),
            priority=item.get("priority"),
            due_at=calendar.moment(item.get("due_at"), "dueAt", END_OF_DAY),
            closes_at=calendar.moment(item.get("closes_at"), "closesAt", END_OF_DAY),
        )
        if state != TaskState.DONE:
            replace = item.get("replace")
            place_task(
                session,
                planner,
                idea,
                slot or PlanSlot.THIS_WEEK,
                item.get("position"),
                find_task(session, access, planner, replace) if replace else None,
                timestamp,
            )
        if state != TaskState.TODO or item.get("completed_at"):
            _set_state(session, access, planner, idea, state, item.get("completed_at"), timestamp)
        return idea.id

    return describe(session, planner, _each(items, lambda item: item["title"], write))
