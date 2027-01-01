"""The personal plan: BIG 3, BIG 5, weeks that roll over by themselves, and what got done."""

from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, date, datetime, timedelta

import pytest
from conftest import add_user
from sqlmodel import Session, select

from vibepod_board import permissions, schemas
from vibepod_board.access import admin_access, token_access, user_access
from vibepod_board.enums import BoardColumn, IdeaStatus, Workflow
from vibepod_board.errors import BadRequest, Conflict, Forbidden, NotFound
from vibepod_board.services import (
    board,
    claims,
    conversation,
    documents,
    ideas,
    plan,
    plan_writes,
    planner,
    project_archive,
    projects,
    tokens,
    transfer,
    users,
)
from vibepod_board.tables import ActivityEventRow, BoardCardRow, PlanEntryRow

ADMIN = admin_access("admin")
# A Friday in the middle of a period, at noon in Vienna.
NEW_YEAR = datetime(2027, 1, 1, 11, tzinfo=UTC)


class Clock:
    """Lets a test decide what time it is for everything that asks `now()`."""

    def __init__(self, monkeypatch: pytest.MonkeyPatch) -> None:
        self.moment = NEW_YEAR
        for module in (planner, plan_writes, ideas, board, conversation):
            monkeypatch.setattr(module, "now", self.now)

    def now(self) -> datetime:
        # Later each time, as in life; two writes never share a moment.
        self.moment += timedelta(milliseconds=5)
        return self.moment

    def set(self, *parts: int) -> None:
        self.moment = datetime(*parts, tzinfo=UTC)


@pytest.fixture
def clock(monkeypatch: pytest.MonkeyPatch) -> Clock:
    return Clock(monkeypatch)


@pytest.fixture
def home(session: Session, clock: Clock):
    """The personal project, chosen as such."""
    project = projects.create_project(session, "FR", "Frogs", workflow=Workflow.SIMPLE)
    planner.update_settings(session, ADMIN, time_zone="Europe/Vienna", project="FR")
    return project


@pytest.fixture
def app(session: Session, clock: Clock):
    """A project that agents work in."""
    return projects.create_project(session, "VP", "VibePod")


def add(session: Session, title: str, **fields) -> schemas.PlanTask:
    return plan_writes.add_tasks(session, ADMIN, [{"title": title, **fields}])[0]


def put(session: Session, task: str, slot: str, access=ADMIN, **more) -> schemas.PlanTask:
    return plan_writes.plan_tasks(session, access, [{"task": task, "slot": slot, **more}])[0]


def say(session: Session, access=ADMIN, **states) -> None:
    items = [{"task": task.strip("_"), "state": state} for task, state in states.items()]
    plan_writes.set_task_states(session, access, items)


def read(session: Session, access=ADMIN) -> schemas.PersonalPlan:
    return plan.personal_plan(session, access)


def keys(tasks: list[schemas.PlanTask]) -> list[str]:
    return [task.key for task in tasks]


def big3(session: Session, access=ADMIN) -> dict[int | None, str]:
    return {task.position: task.key for task in read(session, access).big3}


# --- adding ----------------------------------------------------------------------------


def test_a_new_task_goes_to_this_week_of_the_personal_project(session: Session, home) -> None:
    task = add(session, "  Clean mailbox ", priority="A", due_at="2027-01-06T17:30")

    # Its number can't be taken for one of the BIG 3.
    assert task.key == "FR-11"
    assert (task.title, task.state, task.column, task.slot) == (
        "Clean mailbox",
        "todo",
        "ready",
        "this_week",
    )
    assert task.due_at == datetime(2027, 1, 6, 16, 30, tzinfo=UTC)
    assert keys(read(session).this_week) == ["FR-11"]


def test_a_task_can_be_added_as_done_already(session: Session, home) -> None:
    [now_done, yesterday, today] = plan_writes.add_tasks(
        session,
        ADMIN,
        [
            {"title": "Plant grass for the cats", "state": "done"},
            {"title": "Forward the invoice", "state": "done", "completed_at": "2026-12-31"},
            # Noon is still to come for somebody who logs in the morning.
            {"title": "Water the plants", "state": "done", "completed_at": "2027-01-01"},
        ],
    )

    assert now_done.state == yesterday.state == today.state == "done"
    assert yesterday.completed_at == datetime(2026, 12, 31, 11, tzinfo=UTC)
    shown = read(session)
    assert shown.done_today == 2
    assert shown.done_in_period == 3
    assert keys(shown.this_week) == []
    with pytest.raises(BadRequest, match="has no place in the plan"):
        add(session, "Both", state="done", slot="big3")


def test_a_task_can_be_added_to_any_project_and_slot(session: Session, home, app) -> None:
    started = add(session, "Draft the slides", state="doing", slot="big3")
    idea = add(session, "Report errors as text", project="VP", slot="next_week")

    assert (started.state, started.position) == ("doing", 1)
    # A project of agents keeps its refinement step, and the task is planned all the same.
    assert (idea.key, idea.column, idea.slot) == ("VP-1", None, "next_week")
    assert ideas.get_idea(session, ADMIN, "VP-1").status == IdeaStatus.IDEA


def test_without_a_personal_project_a_new_task_needs_one_named(session: Session, app) -> None:
    with pytest.raises(BadRequest, match="Name a project, or choose your personal project"):
        add(session, "Homeless")
    assert ideas.list_ideas(session, ADMIN) == []


# --- BIG 3 and BIG 5 -------------------------------------------------------------------


def test_a_fourth_big3_task_is_refused_or_swapped(session: Session, home) -> None:
    for title in ("One", "Two", "Three", "Four"):
        add(session, title)
    for task in ("11", "12", "13"):
        put(session, task, "big3")
    assert big3(session) == {1: "FR-11", 2: "FR-12", 3: "FR-13"}

    with pytest.raises(Conflict, match=r"BIG 3 is full \(1: FR-11 One, 2: FR-12 Two, 3: FR-13"):
        put(session, "14", "big3")
    with pytest.raises(Conflict, match=r"has a task there already \(2: FR-12 Two\)"):
        put(session, "13", "none")
        put(session, "14", "big3", position=2)
    put(session, "13", "big3")

    put(session, "14", "big3", replace="2")

    assert big3(session) == {1: "FR-11", 2: "FR-14", 3: "FR-13"}
    assert keys(read(session).this_week) == ["FR-12"]
    with pytest.raises(Conflict, match="FR-12 can't be replaced: it is not in BIG 3"):
        put(session, "12", "big3", replace="FR-12")


def test_big3_numbers_can_trade_places(session: Session, home) -> None:
    for title in ("One", "Two", "Three"):
        add(session, title, slot="big3")

    put(session, "3", "big3", position=1)
    assert big3(session) == {1: "FR-13", 2: "FR-12", 3: "FR-11"}

    # Several at once: the numbers are those from before the first move.
    plan_writes.plan_tasks(
        session,
        ADMIN,
        [
            {"task": "3", "slot": "big3", "position": 1},
            {"task": "1", "slot": "big3", "position": 2},
            {"task": "2", "slot": "big3", "position": 3},
        ],
    )
    assert big3(session) == {1: "FR-11", 2: "FR-13", 3: "FR-12"}


def test_a_finished_task_frees_its_place_but_keeps_its_number_for_the_day(
    session: Session, home, clock: Clock
) -> None:
    for title in ("One", "Two", "Three", "Four"):
        add(session, title, slot="big3" if title != "Four" else None)

    say(session, _2="done")

    shown = read(session)
    assert shown.free_big3 == [2]
    assert [(task.position, task.state) for task in shown.big3] == [
        (1, "todo"),
        (2, "done"),
        (3, "todo"),
    ]
    # Three is still three, and two can be taken back.
    say(session, _2="doing")
    assert read(session).free_big3 == []
    say(session, _2="done")

    # The next task gets the free number, and the one that is done leaves it.
    put(session, "14", "big3")
    assert big3(session) == {1: "FR-11", 2: "FR-14", 3: "FR-13"}

    # A day later a finished task is gone from BIG 3 without anything having run.
    say(session, _1="done")
    clock.set(2027, 1, 2, 11)
    shown = read(session)
    assert keys(shown.big3) == ["FR-14", "FR-13"]
    assert shown.free_big3 == [1]
    with pytest.raises(NotFound, match="There is no task 1 in BIG 3"):
        say(session, _1="doing")


def test_two_writes_at_once_cannot_take_the_same_place(session: Session, home, db) -> None:
    for title in ("One", "Two", "Three", "Four", "Five", "Six"):
        add(session, title)
    session.commit()

    def try_to_put(task: str) -> bool:
        with Session(db) as other:
            try:
                put(other, task, "big3")
            except Conflict:
                return False
            return True

    with ThreadPoolExecutor(max_workers=6) as pool:
        placed = list(pool.map(try_to_put, ("11", "12", "13", "14", "15", "16")))

    assert placed.count(True) == 3
    session.expire_all()
    assert set(big3(session)) == {1, 2, 3}


def test_big5_holds_five(session: Session, home) -> None:
    for number in range(6):
        add(session, f"Task {number}", slot="big5" if number < 5 else None)

    with pytest.raises(Conflict, match=r"BIG 5 is full \(FR-11 Task 0, FR-12 Task 1"):
        put(session, "16", "big5")
    put(session, "16", "big5", replace="13")

    shown = read(session)
    assert keys(shown.big5) == ["FR-11", "FR-12", "FR-14", "FR-15", "FR-16"]
    assert keys(shown.this_week) == ["FR-13"]
    with pytest.raises(BadRequest, match="Only BIG 3 has numbers"):
        put(session, "16", "big5", position=2)


def test_big3_tasks_carry_their_steps(session: Session, home) -> None:
    add(session, "Publish part 2", slot="big3", details="Intro\n- [x] Copy it\n- [ ] Set the date")
    add(session, "Elsewhere", details="- [ ] Not shown")

    shown = read(session)

    assert [(step.text, step.done) for step in shown.big3[0].steps or []] == [
        ("Copy it", True),
        ("Set the date", False),
    ]
    assert shown.this_week[0].steps is None


# --- weeks -----------------------------------------------------------------------------


def test_weeks_roll_over_by_themselves(session: Session, home, clock: Clock) -> None:
    add(session, "Now")
    add(session, "Soon", slot="next_week")
    add(session, "Sometime", slot="later")

    # Saturday is still this week, Sunday is the next one.
    clock.set(2027, 1, 2, 22, 30)
    assert keys(read(session).this_week) == ["FR-11"]
    clock.set(2027, 1, 2, 23, 30)
    shown = read(session)
    assert keys(shown.left_over) == ["FR-11"]
    assert keys(shown.this_week) == ["FR-12"]
    assert keys(shown.later) == ["FR-13"]

    # Keeping it puts it in the new week, and it still shows how long it has waited.
    kept = put(session, "11", "this_week")
    assert (kept.slot, kept.since) == ("this_week", date(2027, 1, 1))
    assert keys(read(session).this_week) == ["FR-12", "FR-11"]


def test_tasks_keep_the_order_they_are_given_in(session: Session, home) -> None:
    for title in ("One", "Two", "Three"):
        add(session, title)

    plan_writes.plan_tasks(
        session, ADMIN, [{"task": task, "slot": "this_week"} for task in ("13", "11", "12")]
    )

    assert keys(read(session).this_week) == ["FR-13", "FR-11", "FR-12"]


def test_nothing_in_the_personal_project_gets_lost(session: Session, home) -> None:
    ideas.create_idea(session, ADMIN, "Added on the board", project_id=home.id)
    started = ideas.create_idea(session, ADMIN, "Started on the board", project_id=home.id)
    board.move_card(session, ADMIN, started.id, BoardColumn.IN_PROGRESS)

    shown = read(session)

    assert keys(shown.later) == ["FR-11"]
    assert keys(shown.this_week) == keys(shown.doing) == ["FR-12"]
    # Pausing it does not hide it.
    say(session, _12="todo")
    assert keys(read(session).this_week) == ["FR-12"]


def test_later_lists_dates_first_and_then_by_priority(session: Session, home, clock) -> None:
    add(session, "Old", slot="later")
    add(session, "New", slot="later")
    add(session, "Important", slot="later", priority="A")
    add(session, "February", slot="later", due_at="2027-02-01")
    add(session, "January", slot="later", closes_at="2027-01-31")

    titles = [task.title for task in read(session).later]

    assert titles == ["January", "February", "Important", "Old", "New"]


# --- state -----------------------------------------------------------------------------


def test_a_check_in_names_several_tasks_at_once(session: Session, home) -> None:
    for title in ("One", "Two", "Three"):
        add(session, title, slot="big3")
    add(session, "Fourteen", slot="later")

    changed = plan_writes.set_task_states(
        session,
        ADMIN,
        [
            {"task": "1", "state": "done"},
            {"task": "3", "state": "done", "completed_at": "2026-12-31"},
            {"task": "14", "state": "doing"},
        ],
    )

    assert [(task.key, task.state) for task in changed] == [
        ("FR-11", "done"),
        ("FR-13", "done"),
        ("FR-14", "doing"),
    ]
    # What was started belongs to this week, wherever it was waiting.
    assert changed[2].slot == "this_week"
    shown = read(session)
    assert keys(shown.doing) == ["FR-14"]
    assert shown.done_today == 1
    assert shown.done_in_period == 2
    card = board.get_card(session, ADMIN, "FR-13")
    assert card.column == "done"
    assert card.completed_at == datetime(2026, 12, 31, 11, tzinfo=UTC)


def test_one_wrong_name_changes_nothing(session: Session, home) -> None:
    add(session, "One", slot="big3")

    with pytest.raises(NotFound, match=r"Batch item 2 \(2\) failed: There is no task 2 in BIG 3"):
        say(session, _1="done", _2="done")

    assert read(session).big3[0].state == "todo"
    with pytest.raises(BadRequest, match="Only a task that is done has a completion date"):
        plan_writes.set_task_states(
            session, ADMIN, [{"task": "1", "state": "doing", "completed_at": "2026-12-31"}]
        )


def test_a_task_of_agents_keeps_its_columns(session: Session, home, app) -> None:
    for title in ("Approved", "Refined", "Claimed"):
        ideas.create_idea(session, ADMIN, title, project_id=app.id)
    ideas.mark_ready(session, ADMIN, "VP-1")
    board.move_card(session, ADMIN, "VP-1", BoardColumn.PR_READY)

    # In PR ready it is under way already, so starting it moves nothing.
    say(session, **{"VP-1": "doing"})
    assert board.get_card(session, ADMIN, "VP-1").column == "pr_ready"
    # Pausing it would throw the review away.
    with pytest.raises(Conflict, match="VP-1 is in pr ready; move it on the board"):
        say(session, **{"VP-1": "todo"})

    # Starting a task that is not on the board yet puts it there.
    say(session, **{"VP-2": "doing"})
    assert board.get_card(session, ADMIN, "VP-2").column == "in_progress"
    assert ideas.get_idea(session, ADMIN, "VP-2").status == IdeaStatus.READY

    # What a worker does is not what its owner does, unless they planned it.
    ideas.mark_ready(session, ADMIN, "VP-3")
    board.move_card(session, ADMIN, "VP-3", BoardColumn.PLANNED)
    claims.claim_task(session, ADMIN, app.id, "Runner::laptop", task="VP-3")
    assert keys(read(session).doing) == ["VP-2"]
    with pytest.raises(Conflict, match="VP-3 is being worked on by Runner::laptop"):
        say(session, **{"VP-3": "todo"})


def test_dropped_and_finished_tasks_are_not_planned_by_mistake(session: Session, home) -> None:
    add(session, "Dropped", slot="big3")
    add(session, "Done", slot="big3")
    ideas.update_idea(session, ADMIN, "FR-11", status="denied")
    say(session, _12="done")

    assert keys(read(session).big3) == ["FR-12"]
    with pytest.raises(Conflict, match="FR-11 was dropped"):
        put(session, "11", "big3")
    with pytest.raises(Conflict, match="FR-12 is done"):
        put(session, "12", "this_week")
    # Wanted again after all.
    say(session, _11="todo")
    assert ideas.get_idea(session, ADMIN, "FR-11").status == IdeaStatus.READY
    assert big3(session) == {1: "FR-11", 2: "FR-12"}


def test_planning_is_private_and_leaves_the_task_alone(session: Session, home, app) -> None:
    task = ideas.create_idea(session, ADMIN, "Shared", project_id=app.id)
    before = len(session.exec(select(ActivityEventRow)).all())

    put(session, "VP-1", "big3")

    assert len(session.exec(select(ActivityEventRow)).all()) == before
    assert ideas.get_idea(session, ADMIN, "VP-1").updated_at == task.updated_at
    say(session, **{"VP-1": "done"})
    assert session.exec(select(ActivityEventRow)).all()[-1].type.startswith("board")


# --- what comes up ---------------------------------------------------------------------


def test_needs_you_shows_approved_work_without_a_pull_request(
    session: Session, home, app, clock: Clock
) -> None:
    clock.set(2026, 11, 16, 12)
    for title in ("Approved", "Opened", "Asked"):
        task = ideas.create_idea(session, ADMIN, title, project_id=app.id)
        ideas.mark_ready(session, ADMIN, task.id)
    for key in ("VP-1", "VP-2"):
        board.move_card(session, ADMIN, key, BoardColumn.REVIEW)
        conversation.approve_review(session, ADMIN, key)
    opened = session.exec(select(BoardCardRow).where(BoardCardRow.title == "Opened")).one()
    opened.github_pr_url = "https://github.com/vibepod/app/pull/1"
    session.commit()
    clock.set(2027, 1, 1, 11)
    # An edit does not make the approval look younger than it is.
    board.update_card(session, ADMIN, "VP-1", branch_name="feature/errors")
    board.move_card(session, ADMIN, "VP-3", BoardColumn.PLANNED)
    claims.claim_task(session, ADMIN, app.id, "Runner::laptop", task="VP-3")
    claims.release_task(
        session, ADMIN, "VP-3", "Runner::laptop", outcome="needs_input", note="Which locale?"
    )

    needs = {task.key: task for task in read(session).needs_you}

    assert set(needs) == {"VP-1", "VP-3"}
    assert needs["VP-1"].need == "pull_request"
    assert needs["VP-1"].since == date(2026, 11, 16)
    assert needs["VP-3"].need == "answer"
    assert needs["VP-3"].question == "Which locale?"


def test_coming_up_goes_by_date_wherever_a_task_is(session: Session, home, app) -> None:
    add(session, "Late", slot="later", due_at="2026-12-28T09:00")
    add(session, "Tomorrow", slot="next_week", due_at="2027-01-02T09:00")
    add(session, "On the last day", slot="later", due_at="2027-01-08")
    add(session, "Too far", slot="later", due_at="2027-01-09T00:00")
    add(session, "Closes first", slot="later", closes_at="2027-01-03", due_at="2027-02-01")
    add(session, "Now", slot="big3", due_at="2027-01-01T17:30")
    ideas.create_idea(
        session, ADMIN, "Unplanned", project_id=app.id, due_at="2027-01-04T09:00:00+01:00"
    )

    titles = [task.title for task in read(session).coming_up]

    assert titles == ["Late", "Tomorrow", "Closes first", "Unplanned", "On the last day"]


def test_quick_tasks_are_found_by_their_label(session: Session, home, app) -> None:
    add(session, "Check the links", labels=["Quick"], slot="later")
    add(session, "Sign the form", labels=["quick"], slot="big3")
    add(session, "Write the book", labels=["slow"])
    ideas.create_idea(session, ADMIN, "Fix a typo", project_id=app.id, labels=["quick"])

    assert {task.title for task in read(session).quick} == {"Check the links", "Fix a typo"}


def test_a_period_lists_what_was_done_by_day(session: Session, home, app, clock: Clock) -> None:
    for title, done in (
        ("Dinner", "2026-12-26T22:30"),
        ("Breakfast", "2026-12-27T08:00"),
        ("Lunch", "2026-12-27T13:00"),
        ("Grass", "2026-12-31"),
    ):
        add(session, title, state="done", completed_at=done)
    add(session, "Shipped", project="VP", state="done")
    clock.set(2026, 12, 21, 12)
    add(session, "Put off")
    clock.set(2027, 1, 1, 12)

    current = plan.plan_period(session, ADMIN)

    assert (current.period.start, current.period.end) == (date(2026, 12, 27), date(2027, 1, 9))
    assert [(day.date.day, [task.title for task in day.items]) for day in current.days] == [
        (1, ["Shipped"]),
        (31, ["Grass"]),
        (27, ["Lunch", "Breakfast"]),
    ]
    assert current.done == 4
    assert keys(current.left_over or []) == ["FR-15"]
    assert current.has_earlier

    before = plan.plan_period(session, ADMIN, -1)
    assert [task.title for day in before.days for task in day.items] == ["Dinner"]
    assert before.left_over is None
    assert not before.has_earlier
    with pytest.raises(BadRequest, match="has not begun"):
        plan.plan_period(session, ADMIN, 1)

    # Finished work stays finished when its card or its project is put away.
    board.archive_done_cards(session, ADMIN, home.id)
    project_archive.archive_project(session, ADMIN, "VP")
    assert plan.plan_period(session, ADMIN).done == 4


# --- whose plan it is ------------------------------------------------------------------


def test_two_people_plan_the_same_task_differently(session: Session, home, app) -> None:
    user_id = add_user(session, "rebecca", app.id)
    rebecca = user_access(user_id, "rebecca", [app.id])
    ideas.create_idea(session, ADMIN, "Shared", project_id=app.id)
    put(session, "VP-1", "big3")
    put(session, "VP-1", "next_week", rebecca)

    assert big3(session) == {1: "VP-1"}
    assert big3(session, rebecca) == {}
    assert keys(read(session, rebecca).next_week) == ["VP-1"]
    # Each has their own numbers.
    with pytest.raises(NotFound, match="There is no task 1 in BIG 3"):
        say(session, rebecca, _1="done")


def test_a_token_works_on_the_plan_of_its_owner_as_far_as_it_reaches(
    session: Session, home, app
) -> None:
    created = tokens.create_token(session, "Phone", [app.id])
    token = token_access(created.item.id, [app.id])
    add(session, "Private", slot="big3")
    ideas.create_idea(session, ADMIN, "Shared", project_id=app.id)
    put(session, "VP-1", "big3", token)

    assert big3(session) == {1: "FR-11", 2: "VP-1"}
    shown = read(session, token)
    assert keys(shown.big3) == ["VP-1"]
    assert shown.hidden_big3 == [1]
    assert shown.free_big3 == [3]
    assert shown.settings.project is None
    add(session, "Third", slot="big3")
    ideas.create_idea(session, ADMIN, "Fourth", project_id=app.id)
    with pytest.raises(Conflict) as refused:
        put(session, "VP-2", "big3", token)
    assert "1: a task this token may not read, 2: VP-1 Shared" in str(refused.value)
    with pytest.raises(Forbidden):
        say(session, token, _1="done")
    with pytest.raises(Forbidden, match="not among this token's projects"):
        plan_writes.add_tasks(session, token, [{"title": "Where to?"}])


def test_a_token_needs_the_permissions_for_what_it_does(session: Session, home, app) -> None:
    created = tokens.create_token(session, "Reader", [app.id, home.id])
    board_only = {"board": "write"}
    tasks_only = {"tasks": "write"}
    ideas.create_idea(session, ADMIN, "Unrefined", project_id=app.id)

    mover = token_access(created.item.id, [app.id], {app.id: permissions.normalize(board_only)})
    with pytest.raises(Forbidden, match="no write access to Tasks"):
        say(session, mover, **{"VP-1": "doing"})
    writer = token_access(created.item.id, [home.id], {home.id: permissions.normalize(tasks_only)})
    with pytest.raises(Forbidden, match="no write access to Board"):
        plan_writes.add_tasks(session, writer, [{"title": "Done", "state": "done"}])
    assert ideas.list_ideas(session, ADMIN, home.id) == []
    with pytest.raises(Forbidden, match="belongs to nobody"):
        read(session, token_access("gone", [app.id]))


def test_a_personal_project_shows_in_the_plan_of_its_owner_only(
    session: Session, home, app
) -> None:
    garden = projects.create_project(session, "GA", "Garden", workflow=Workflow.SIMPLE)
    user_id = add_user(session, "rebecca", garden.id)
    rebecca = user_access(user_id, "rebecca", [garden.id])
    planner.update_settings(session, rebecca, project="GA")
    plan_writes.add_tasks(
        session, rebecca, [{"title": "Roses", "due_at": "2027-01-02", "labels": ["quick"]}]
    )

    # The admin can open every project, but these are not the admin's tasks.
    shown = read(session)
    assert keys([*shown.coming_up, *shown.quick]) == []
    with pytest.raises(Conflict, match="personal project of somebody else"):
        put(session, "GA-11", "big3")
    assert keys(read(session, rebecca).coming_up) == ["GA-11"]


def test_the_admins_personal_project_stays_out_of_the_plans_of_users(
    session: Session, home, app
) -> None:
    user_id = add_user(session, "rebecca", home.id, app.id)
    rebecca = user_access(user_id, "rebecca", [home.id, app.id])
    add(session, "Dentist", due_at="2027-01-02", labels=["quick"])
    add(session, "Shopping", state="done")

    shown = read(session, rebecca)

    assert keys([*shown.coming_up, *shown.quick]) == []
    assert (shown.done_today, plan.plan_period(session, rebecca).done) == (0, 0)
    with pytest.raises(Conflict, match="personal project of somebody else"):
        put(session, "FR-11", "big3", rebecca)


def test_a_task_somebody_can_no_longer_open_takes_up_no_room(
    session: Session, home, app, clock: Clock
) -> None:
    for number in range(3):
        ideas.create_idea(session, ADMIN, f"Task {number}", project_id=app.id)
        put(session, f"VP-{number + 1}", "big3")
    add(session, "Instead")

    project_archive.archive_project(session, ADMIN, "VP")

    assert read(session).free_big3 == [1, 2, 3]
    with pytest.raises(Conflict, match="Project VP is archived"):
        put(session, "VP-1", "this_week")
    put(session, "11", "big3")
    assert big3(session) == {1: "FR-11"}
    # The others are where they were once the project is back.
    project_archive.restore_project(session, ADMIN, "VP")
    assert big3(session) == {1: "FR-11", 2: "VP-2", 3: "VP-3"}


def test_deleting_a_task_or_a_person_takes_their_entries_along(session: Session, home, app) -> None:
    user_id = add_user(session, "rebecca", app.id)
    ideas.create_idea(session, ADMIN, "Shared", project_id=app.id)
    put(session, "VP-1", "big3")
    put(session, "VP-1", "big3", user_access(user_id, "rebecca", [app.id]))
    assert len(session.exec(select(PlanEntryRow)).all()) == 2

    users.delete_user(session, user_id)
    assert len(session.exec(select(PlanEntryRow)).all()) == 1
    ideas.delete_idea(session, ADMIN, "VP-1")
    assert session.exec(select(PlanEntryRow)).all() == []
    assert read(session).free_big3 == [1, 2, 3]


def test_replacing_a_project_by_an_import_keeps_it_in_the_plan(session: Session, home) -> None:
    add(session, "Stays", slot="big3")
    bundle = transfer.export_project(session, home.id)
    add(session, "Not in the file", slot="big3")

    transfer.import_project(session, bundle, replace_existing=True)

    assert big3(session) == {1: "FR-11"}
    shown = read(session)
    assert shown.settings.project is not None
    assert shown.settings.project.key == "FR"


# --- settings --------------------------------------------------------------------------


def test_settings_have_defaults_and_are_checked(session: Session, clock: Clock, app) -> None:
    settings = read(session).settings
    assert (settings.time_zone, settings.period_days, settings.project) == (None, 14, None)

    planner.update_settings(session, ADMIN, period_days=7, period_end=date(2027, 1, 3))
    shown = read(session)
    assert (shown.week.start, shown.week.end) == (date(2026, 12, 28), date(2027, 1, 3))
    assert shown.period == shown.week

    for wrong, refusal in (
        ({"time_zone": "Mars/Olympus"}, "Unknown time zone"),
        ({"period_days": 10}, "A period has whole weeks"),
        ({"project": "XX"}, "Project not found"),
    ):
        with pytest.raises((BadRequest, NotFound), match=refusal):
            planner.update_settings(session, ADMIN, **wrong)
    planner.update_settings(session, ADMIN, project="VP")
    planner.update_settings(session, ADMIN, project="", time_zone="")
    settings = read(session).settings
    assert (settings.time_zone, settings.project) == (None, None)


def test_choosing_a_project_with_tasks_leaves_their_numbers_alone(session: Session, app) -> None:
    for title in ("One", "Two", "Three"):
        ideas.create_idea(session, ADMIN, title, project_id=app.id)
    planner.update_settings(session, ADMIN, project="VP")

    assert add(session, "Four").key == "VP-4"
    # A low number is always the BIG 3, so an old task with one needs its key.
    with pytest.raises(NotFound, match="There is no task 2 in BIG 3"):
        put(session, "2", "big3")
    put(session, "VP-2", "big3")
    assert put(session, "4", "big3").key == "VP-4"


def test_linked_notes_are_untouched(session: Session, home) -> None:
    task = add(session, "Notes")
    documents.create_document(
        session, ADMIN, title="Plan", project_id=home.id, linked_idea_ids=[task.id]
    )
    say(session, _11="done")
    assert documents.list_documents(session, ADMIN, home.id)[0].linked_idea_ids == [task.id]
