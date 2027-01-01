"""Bringing a Trello board over: its cards become tasks of a simple project, and the list a card
is in says where the task goes in the personal plan, or that it is done.

There is no preview of its own. The caller ends the transaction, so looking first is the same
import rolled back.
"""

import re
from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date, datetime
from enum import StrEnum
from fnmatch import fnmatchcase

from sqlmodel import Session, col, select

from vibepod_board.access import AdminAccess, UserAccess
from vibepod_board.enums import BoardColumn, IdeaStatus, PlanSlot
from vibepod_board.errors import BadRequest, Conflict
from vibepod_board.schemas import Project, now
from vibepod_board.services.board import card_for
from vibepod_board.services.common import (
    add_activity,
    assert_project_active,
    new_id,
    normalize_list,
    project_from_row,
    require_project,
)
from vibepod_board.services.ideas import next_task_number
from vibepod_board.services.plan import QUICK_LABEL, open_entries
from vibepod_board.services.plan_writes import (
    LIMITS,
    entry_for,
    find_task,
    place_task,
    project_for,
)
from vibepod_board.services.planner import Planner, hold_plan, plan_owner, planner_for
from vibepod_board.services.workflow import is_simple
from vibepod_board.tables import IdeaRow, ProjectRow
from vibepod_board.trello import (
    ORIGIN,
    FinishedList,
    TrelloBoard,
    TrelloCard,
    TrelloList,
    details_of,
    entered_list,
    origins,
    short_link,
    title_and_priority,
)


class Place(StrEnum):
    """What the cards of a list become."""

    BIG3 = "big3"
    BIG5 = "big5"
    # This week, and started.
    DOING = "doing"
    THIS_WEEK = "this_week"
    NEXT_WEEK = "next_week"
    # Later for a card with a date, because it comes up by that date. Next week otherwise.
    NEXT = "next"
    LATER = "later"
    # Later, with the label that makes it a quick one.
    QUICK = "quick"
    DONE = "done"
    SKIP = "skip"


Rule = tuple[str, Place]
# For lists the caller says nothing about.
KNOWN_LISTS: tuple[Rule, ...] = (
    ("*big 3*", Place.BIG3),
    ("*big 5*", Place.BIG5),
    ("doing", Place.DOING),
    ("this week", Place.THIS_WEEK),
    ("next week", Place.NEXT_WEEK),
    ("next", Place.NEXT),
    ("later", Place.LATER),
    ("backlog", Place.LATER),
    ("low hanging fruits", Place.QUICK),
    ("done*", Place.DONE),
)
_SLOTS = {
    Place.BIG3: PlanSlot.BIG3,
    Place.BIG5: PlanSlot.BIG5,
    Place.DOING: PlanSlot.THIS_WEEK,
    Place.THIS_WEEK: PlanSlot.THIS_WEEK,
    Place.NEXT_WEEK: PlanSlot.NEXT_WEEK,
    Place.NEXT: PlanSlot.NEXT_WEEK,
    Place.LATER: PlanSlot.LATER,
    Place.QUICK: PlanSlot.LATER,
}
DONE = "done"
HERE_ALREADY = "here already"
_TASK_KEY = re.compile(r"\b([A-Z]{1,3})-(\d{1,6})\b")


@dataclass
class ListReport:
    name: str
    # Where the cards went, a slot, "done" or "here already", with how many.
    went: Counter[str] = field(default_factory=Counter)
    # The day a list of done ones is named after, and how many of them have a guessed day.
    last_day: date | None = None
    guessed: int = 0


@dataclass
class ImportReport:
    board: str
    project: Project
    time_zone: str
    lists: list[ListReport] = field(default_factory=list)
    # Lists no rule is for, with the number of their cards.
    unknown_lists: dict[str, int] = field(default_factory=dict)
    # Day cards that were mistyped: the list, what is written, and the day it is taken for.
    corrected: list[tuple[str, str, date | None]] = field(default_factory=list)
    # Open cards that name a task of another project, by title, with their link and its key.
    naming: list[tuple[str, str, str]] = field(default_factory=list)
    # Cards that stood for a task the board has, by title, with its key.
    stood_for: list[tuple[str, str]] = field(default_factory=list)
    imported: int = 0
    # Cards and comments that stay in Trello.
    archived: int = 0
    comments: int = 0


@dataclass
class _Item:
    card: TrelloCard
    report: ListReport
    # None for a done one.
    slot: PlanSlot | None
    completed_at: datetime | None = None
    guessed: bool = False
    started: bool = False
    quick: bool = False


def place_for(name: str, rules: Iterable[Rule]) -> Place | None:
    """The first rule for a list with this name. `*` stands for any text."""
    name = name.strip().lower()
    for pattern, place in rules:
        pattern = pattern.strip().lower()
        if name == pattern or fnmatchcase(name, pattern):
            return place
    return None


def _target(
    session: Session, access: AdminAccess | UserAccess, planner: Planner, reference: str | None
) -> ProjectRow:
    project = require_project(session, project_for(session, access, planner, reference))
    assert_project_active(session, project.id)
    if not is_simple(session, project.id):
        raise Conflict(
            f"{project.key} is a project for agents; a Trello board goes into a simple one"
        )
    return project


def _imported_before(session: Session, planner: Planner) -> set[str]:
    """The cards that came over already, whichever project they went to."""
    found = session.exec(
        select(IdeaRow.details).where(
            col(IdeaRow.project_id).in_(planner.projects),
            col(IdeaRow.details).contains(ORIGIN, autoescape=True),
        )
    )
    return {link for details in found for link in origins(details)}


def _items(
    board: TrelloBoard,
    column: TrelloList,
    place: Place,
    report: ImportReport,
    planner: Planner,
    entered: Mapping[str, datetime],
    timestamp: datetime,
) -> list[_Item]:
    """The cards of one list, as the tasks they become."""
    listed = ListReport(column.name)
    report.lists.append(listed)
    cards = board.cards_in(column)
    if place == Place.DONE:
        finished = FinishedList(column, cards, entered, planner.calendar)
        # The period of the current list ends on a day that is still to come.
        items = [
            _Item(card, listed, None, min(done.moment, timestamp), guessed=not done.known)
            for card, done in finished
        ]
        listed.last_day = finished.last
        for written, day in finished.corrected.items():
            report.corrected.append((column.name, written, day))
        return items
    items = []
    for card in cards:
        if card.due_complete:
            # Ticked off where it was. That is the last thing one does to a card.
            items.append(_Item(card, listed, None, card.date_last_activity or card.created_at))
            continue
        dated = place == Place.NEXT and card.due is not None
        items.append(
            _Item(
                card,
                listed,
                PlanSlot.LATER if dated else _SLOTS[place],
                started=place == Place.DOING,
                quick=place == Place.QUICK,
            )
        )
    return items


def _task(board: TrelloBoard, project: ProjectRow, item: _Item, timestamp: datetime) -> IdeaRow:
    card = item.card
    title, priority = title_and_priority(card.name)
    done = item.completed_at
    return IdeaRow(
        id=new_id(),
        project_id=project.id,
        task_number=0,
        title=title or "Without a title",
        details=details_of(card, [found for found in board.checklists if found.id_card == card.id]),
        status=IdeaStatus.READY,
        labels=normalize_list(
            [*(label.name or "" for label in card.labels), *([QUICK_LABEL] if item.quick else [])]
        ),
        priority=priority,
        due_at=card.due,
        # Trello says how old a card is, and in what order the cards were worked on.
        created_at=min(card.created_at, done or timestamp),
        updated_at=min(done or card.date_last_activity or card.created_at, timestamp),
    )


def _write(
    session: Session,
    planner: Planner,
    board: TrelloBoard,
    project: ProjectRow,
    items: Sequence[_Item],
    timestamp: datetime,
) -> list[IdeaRow]:
    """Stores a task and its card for each item, in the order they are given."""
    tasks = [_task(board, project, item, timestamp) for item in items]
    # The open ones get the short numbers, which are the ones to be typed from now on.
    numbered = sorted(
        zip(items, tasks, strict=True),
        key=lambda pair: (pair[0].completed_at is not None, pair[1].created_at),
    )
    if numbered:
        first = next_task_number(session, project.id)
        for number, (_, task) in enumerate(numbered, start=first):
            task.task_number = number
        project.last_task_number = first + len(numbered) - 1
    session.add_all(tasks)
    session.flush()
    period = planner.calendar.period()
    for item, task in zip(items, tasks, strict=True):
        card = card_for(task, task.created_at)
        card.updated_at = task.updated_at
        if item.completed_at is not None:
            card.column_name = BoardColumn.DONE
            card.completed_at = item.completed_at
            if planner.calendar.day_of(item.completed_at) < period.start:
                # What was done earlier is history, and would only fill the column.
                card.archived_at = item.completed_at
        elif item.started:
            card.column_name = BoardColumn.IN_PROGRESS
        session.add(card)
    session.flush()
    return tasks


def _slot_with_room(session: Session, planner: Planner, slot: PlanSlot) -> PlanSlot:
    """BIG 3 and BIG 5 can be full, and a Trello list cannot. The rest is for this week."""
    if slot in LIMITS and len(open_entries(session, planner, slot)) >= LIMITS[slot]:
        return PlanSlot.THIS_WEEK
    return slot


def _named_tasks(
    session: Session, planner: Planner, project: ProjectRow, items: Iterable[_Item]
) -> list[tuple[str, str, str]]:
    """Open cards that mention a task of another project: some were only put on the Trello
    board so as not to forget that task."""
    others = {row.key: row.id for row in planner.projects.values() if row.id != project.id}
    mentions = [
        (item.card, key, int(number))
        for item in items
        if item.slot is not None
        for key, number in dict.fromkeys(
            _TASK_KEY.findall(f"{item.card.name}\n{item.card.desc or ''}")
        )
        if key in others
    ]
    found = session.exec(
        select(IdeaRow.project_id, IdeaRow.task_number).where(
            col(IdeaRow.project_id).in_({others[key] for _, key, _ in mentions}),
            col(IdeaRow.task_number).in_({number for _, _, number in mentions}),
        )
    )
    tasks = set(found)
    return [
        (title_and_priority(card.name)[0], card.short_link, f"{key}-{number}")
        for card, key, number in mentions
        if (others[key], number) in tasks
    ]


def _stand_in(
    session: Session,
    access: AdminAccess | UserAccess,
    planner: Planner,
    item: _Item,
    reference: str,
    timestamp: datetime,
) -> tuple[str, str]:
    """Gives the task a card stood for the place of that card, unless it has one."""
    task = find_task(session, access, planner, reference)
    if item.slot is not None and entry_for(session, planner, task.id) is None:
        slot = _slot_with_room(session, planner, item.slot)
        place_task(session, planner, task, slot, None, None, timestamp)
        item.report.went[slot] += 1
    title, _ = title_and_priority(item.card.name)
    return title, f"{planner.projects[task.project_id].key}-{task.task_number}"


def import_board(
    session: Session,
    access: AdminAccess | UserAccess,
    board: TrelloBoard,
    project: str | None = None,
    rules: Sequence[Rule] = (),
    same: Mapping[str, str] | None = None,
) -> ImportReport:
    """Brings the cards over that are not here yet. `rules` say what the cards of a list
    become, before the known ones do. `same` has cards that are no tasks of their own, each
    with the task it stands for. The transaction is the caller's to end."""
    timestamp = now()
    hold_plan(session, plan_owner(session, access))
    planner = planner_for(session, access)
    target = _target(session, access, planner, project)
    report = ImportReport(
        board=board.name,
        project=project_from_row(target),
        time_zone=planner.settings.time_zone or "UTC",
    )
    links = {card.short_link for card in board.cards}
    stands_for = {short_link(link): task for link, task in (same or {}).items()}
    if missing := sorted(set(stands_for) - links):
        raise BadRequest(f"The export has no card {', '.join(missing)}")

    entered = entered_list(board)
    items: list[_Item] = []
    for column in sorted(board.lists, key=lambda column: column.pos):
        held = [card for card in board.cards if card.id_list == column.id]
        if column.closed:
            report.archived += len(held)
            continue
        report.archived += sum(card.closed for card in held)
        place = place_for(column.name, (*rules, *KNOWN_LISTS))
        if place is None:
            if cards := len(board.cards_in(column)):
                report.unknown_lists[column.name] = cards
        elif place != Place.SKIP:
            items += _items(board, column, place, report, planner, entered, timestamp)

    no_tasks = _imported_before(session, planner) | stands_for.keys()
    fresh = [item for item in items if item.card.short_link not in no_tasks]
    written = _write(session, planner, board, target, fresh, timestamp)
    tasks = {item.card.short_link: task for item, task in zip(fresh, written, strict=True)}
    # From the top of each list, so that the first of BIG 3 is 1.
    for item in items:
        task = tasks.get(item.card.short_link)
        if reference := stands_for.get(item.card.short_link):
            report.stood_for.append(_stand_in(session, access, planner, item, reference, timestamp))
        elif task is None:
            item.report.went[HERE_ALREADY] += 1
        elif item.slot is None:
            item.report.went[DONE] += 1
            item.report.guessed += item.guessed
        else:
            slot = _slot_with_room(session, planner, item.slot)
            # A task that waited in Trello has waited since then.
            place_task(session, planner, task, slot, None, None, task.created_at)
            item.report.went[slot] += 1
    report.imported = len(fresh)
    report.naming = _named_tasks(session, planner, target, fresh)
    report.comments = sum(item.card.badges.comments for item in fresh)
    if fresh:
        message = f"Imported {len(fresh)} cards from Trello: {board.name}"
        add_activity(session, "project.imported", message, timestamp)
    return report
