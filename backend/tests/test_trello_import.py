"""Moving from Trello: what the cards of a board become, and on which day they were done."""

import json
from collections import Counter
from datetime import UTC, date, datetime

import pytest
from conftest import add_user
from sqlalchemy import Engine, func
from sqlmodel import Session, select

from vibepod_board import import_trello, trello
from vibepod_board.access import admin_access, user_access
from vibepod_board.enums import Workflow
from vibepod_board.errors import BadRequest, Conflict, NotFound
from vibepod_board.plan_calendar import PlanCalendar, zone_named
from vibepod_board.services import board as boards
from vibepod_board.services import ideas, plan, plan_writes, planner, projects, trello_import
from vibepod_board.services.trello_import import Place
from vibepod_board.steps import parse_steps
from vibepod_board.tables import ActivityEventRow, IdeaRow, PlanEntryRow

ADMIN = admin_access("admin")
# A Friday in the middle of a period that began on 27 December, at noon in Vienna.
NEW_YEAR = datetime(2027, 1, 1, 11, tzinfo=UTC)
VIENNA = PlanCalendar(zone_named("Europe/Vienna"), date(2027, 1, 1))


def at(moment: str) -> datetime:
    return datetime.fromisoformat(moment).replace(tzinfo=UTC)


class Export:
    """A board the way Trello exports it, with what the import reads and a little more."""

    def __init__(self, name: str = "Frogs") -> None:
        self.data: dict = {"id": "b0a4d", "name": name, "prefs": {"background": "green"}}
        self.data |= {"lists": [], "cards": [], "checklists": [], "actions": []}

    def _id(self, created: str) -> str:
        count = sum(len(self.data[kind]) for kind in ("lists", "cards", "checklists"))
        return f"{int(at(created).timestamp()):08x}{count:016x}"

    def list(self, name: str, created: str = "2026-12-20", **more) -> str:
        row = {
            "id": self._id(created),
            "name": name,
            "closed": False,
            "pos": len(self.data["lists"]),
        }
        self.data["lists"].append(row | more)
        return row["id"]

    def card(self, column: str, name: str, created: str = "2026-12-21T08:00", **more) -> str:
        """Adds a card at the bottom of a list and returns its short link."""
        number = len(self.data["cards"]) + 1
        row = {
            "id": self._id(created),
            "name": name,
            "desc": "",
            "closed": False,
            "idList": column,
            "shortLink": f"card{number:04}",
            "pos": number,
            "due": None,
            "dueComplete": False,
            "dateLastActivity": f"{at(created).isoformat()}",
            "labels": [],
            "attachments": [],
            "badges": {"comments": 0, "votes": 0},
        }
        self.data["cards"].append(row | more)
        return row["shortLink"]

    def _card(self, link: str) -> dict:
        return next(card for card in self.data["cards"] if card["shortLink"] == link)

    def moved(self, link: str, column: str, moment: str) -> None:
        card = self._card(link)
        data = {"card": {"id": card["id"]}, "listBefore": {"id": "x"}, "listAfter": {"id": column}}
        # The newest action comes first.
        action = {"type": "updateCard", "date": at(moment).isoformat(), "data": data}
        self.data["actions"].insert(0, action)

    def checklist(self, link: str, name: str, *items: str) -> None:
        rows = [
            {
                "name": item.lstrip("!"),
                "pos": n,
                "state": "complete" if item[0] == "!" else "incomplete",
            }
            for n, item in enumerate(items)
        ]
        # Trello does not promise their order.
        row = {"idCard": self._card(link)["id"], "name": name, "checkItems": rows[::-1]}
        self.data["checklists"].append(row)

    def json(self) -> str:
        return json.dumps(self.data)

    def read(self) -> trello.TrelloBoard:
        return trello.read_board(self.json())


@pytest.fixture(autouse=True)
def new_year(monkeypatch: pytest.MonkeyPatch) -> None:
    for module in (planner, plan_writes, trello_import):
        monkeypatch.setattr(module, "now", lambda: NEW_YEAR)


@pytest.fixture
def home(session: Session):
    """The personal project, chosen as such."""
    project = projects.create_project(session, "FR", "Frogs", workflow=Workflow.SIMPLE)
    planner.update_settings(session, ADMIN, time_zone="Europe/Vienna", project="FR")
    return project


def bring(session: Session, export: Export, access=ADMIN, **options) -> trello_import.ImportReport:
    report = trello_import.import_board(session, access, export.read(), **options)
    session.commit()
    return report


def outcomes(report: trello_import.ImportReport) -> dict[str, Counter]:
    return {listed.name: listed.went for listed in report.lists}


def titles(tasks) -> list[str]:
    return [task.title for task in tasks]


def days(export: Export, name: str) -> dict[str, str]:
    """The day each card of a list was done on, with a `?` when it is a guess."""
    board = export.read()
    column = next(column for column in board.lists if column.name == name)
    finished = trello.FinishedList(
        column, board.cards_in(column), trello.entered_list(board), VIENNA
    )
    return {
        card.name: f"{done.moment.astimezone(VIENNA.zone):%d %b %H:%M}{'' if done.known else ' ?'}"
        for card, done in finished
    }


# --- reading a card ------------------------------------------------------------------


@pytest.mark.parametrize(
    ("name", "expected"),
    [
        ("[A] Write the talk", ("Write the talk", "A")),
        ("  [b]Call  the dentist ", ("Call the dentist", "B")),
        ("Write the talk", ("Write the talk", None)),
        ("[ULG] Hand in the form", ("[ULG] Hand in the form", None)),
        ("[A]", ("[A]", None)),
    ],
)
def test_the_priority_is_read_from_the_title(name: str, expected: tuple) -> None:
    assert trello.title_and_priority(name) == expected


def test_a_card_keeps_its_text_links_and_checklists() -> None:
    export = Export()
    link = export.card(
        export.list("Doing"),
        "Write the talk",
        desc="For the meetup.\n",
        attachments=[
            {"name": "Call [2027]", "url": "https://example.org/call", "isUpload": False},
            {"name": "https://example.org/map", "url": "https://example.org/map"},
        ],
    )
    export.checklist(link, "Before", "!Pick a topic", "Write the abstract")
    board = export.read()

    details = trello.details_of(board.cards[0], board.checklists)

    assert details == (
        "For the meetup.\n\n"
        "- [Call (2027)](https://example.org/call)\n- https://example.org/map\n\n"
        "Imported from https://trello.com/c/card0001\n\n"
        "## Before\n\n- [x] Pick a topic\n- [ ] Write the abstract"
    )
    assert [(step.text, step.done) for step in parse_steps(details)] == [
        ("Pick a topic", True),
        ("Write the abstract", False),
    ]
    assert trello.origins(details) == [link]


@pytest.mark.parametrize("text", ["", "[]", '{"lists": []}', '{"name": "x", "lists": 3}'])
def test_something_else_than_an_export_is_refused(text: str) -> None:
    with pytest.raises(BadRequest, match="not the JSON export of a Trello board"):
        trello.read_board(text)


# --- when it was done ------------------------------------------------------------------


@pytest.mark.parametrize(
    ("name", "around", "expected"),
    [
        ("Done (12 Dec)", "2026-12-06", "2026-12-12"),
        # The period began in the old year.
        ("Done (9 Jan)", "2026-12-28", "2027-01-09"),
        ("Done (Until 28 December)", "2025-01-02", "2024-12-28"),
        ("Done (until 16 Mai)", "2026-05-10", "2026-05-16"),
        ("Done (Until 26. Juli)", "2025-07-20", "2025-07-26"),
        ("Done (29 Feb)", "2028-02-20", "2028-02-29"),
        ("Done (12.12.2026)", "2020-01-01", "2026-12-12"),
        ("Done 2026-12-12", "2020-01-01", "2026-12-12"),
        ("Dec 2026", "2020-01-01", "2026-12-31"),
        ("Feb 2024", "2020-01-01", "2024-02-29"),
        ("Done", "2026-12-06", None),
        ("Done (12 marketing tasks)", "2026-12-06", None),
    ],
)
def test_the_day_a_list_is_named_after(name: str, around: str, expected: str | None) -> None:
    found = trello.last_day(name, date.fromisoformat(around))
    assert found == (date.fromisoformat(expected) if expected else None)


def test_the_day_comes_from_the_move_into_the_list() -> None:
    export = Export()
    doing, done = export.list("Doing"), export.list("Done (12 Dec)")
    moved = export.card(done, "Moved", "2026-11-20T09:00")
    export.moved(moved, done, "2026-12-03T17:30")
    # It went back once, and was done for good on the 10th.
    again = export.card(done, "Moved twice", "2026-11-20T09:00")
    export.moved(again, done, "2026-12-03T18:00")
    export.moved(again, doing, "2026-12-04T08:00")
    export.moved(again, done, "2026-12-10T23:30")
    # Logged on the Sunday after the period.
    late = export.card(done, "Logged late", "2026-12-13T15:00")
    export.moved(late, done, "2026-12-13T15:10")

    assert days(export, "Done (12 Dec)") == {
        "Moved": "03 Dec 18:30",
        # Half past eleven at night in UTC is the next day in Vienna.
        "Moved twice": "11 Dec 00:30",
        "Logged late": "12 Dec 12:00",
    }


def test_without_the_move_the_day_is_a_guess() -> None:
    export = Export()
    done = export.list("Done (12 Dec)")
    export.card(done, "Touched last on the 8th", dateLastActivity="2026-12-08T17:00:00.000Z")
    export.card(done, "Touched later", dateLastActivity="2026-12-20T17:00:00.000Z")
    plain = export.list("Done")
    export.card(plain, "No period", dateLastActivity="2026-12-08T17:00:00.000Z")

    assert days(export, "Done (12 Dec)") == {
        "Touched last on the 8th": "08 Dec 18:00 ?",
        "Touched later": "12 Dec 12:00 ?",
    }
    assert days(export, "Done") == {"No period": "08 Dec 18:00 ?"}


def test_a_card_named_after_a_day_dates_the_ones_below_it() -> None:
    export = Export()
    done = export.list("Done (03 Oct)", "2026-09-20")
    newest = export.card(done, "Above every day", "2026-09-21T08:00")
    export.moved(newest, done, "2026-10-03T07:00")
    # One day after the period, which happens.
    export.card(done, "04.10.2026", "2026-10-04T08:00")
    export.card(done, "On the Sunday", "2026-09-21T08:00")
    # The wrong month, and the right number.
    export.card(done, "01.02.2026", "2026-10-01T08:00")
    export.card(done, "Write the slides", "2026-09-21T08:00")
    export.card(done, "Call the dentist", "2026-09-21T08:00")
    export.card(done, "2026-09-30", "2026-09-30T08:00")
    logged = export.card(done, "Send the invoice", "2026-09-21T08:00")
    # What was written by hand counts more than when it was written.
    export.moved(logged, done, "2026-10-01T06:00")

    assert days(export, "Done (03 Oct)") == {
        "Above every day": "03 Oct 09:00",
        "On the Sunday": "04 Oct 12:00",
        "Write the slides": "01 Oct 12:00",
        "Call the dentist": "01 Oct 12:00",
        "Send the invoice": "30 Sep 12:00",
    }


# --- importing -------------------------------------------------------------------------


def test_lists_become_places(session: Session, home) -> None:
    export = Export()
    quick = export.list("Low Hanging Fruits")
    export.card(quick, "Renew the library card", "2026-01-17T08:00", labels=[{"name": "Home"}])
    week = export.list("This Week")
    export.card(week, "Prepare next week")
    coming = export.list("Next")
    export.card(coming, "CFP PyCon", due="2027-01-17T18:30:00.000Z")
    export.card(coming, "Write backup scripts")
    focus = export.list("Today Focus (BIG 3)")
    for number in range(1, 5):
        export.card(focus, f"Big {number}", pos=100 - number)
    doing = export.list("Doing")
    export.card(doing, "[A] Write the talk", desc="For the meetup.")

    report = bring(session, export)

    assert outcomes(report) == {
        "Low Hanging Fruits": {"later": 1},
        "This Week": {"this_week": 1},
        "Next": {"later": 1, "next_week": 1},
        "Today Focus (BIG 3)": {"big3": 3, "this_week": 1},
        "Doing": {"this_week": 1},
    }
    shown = plan.personal_plan(session, ADMIN)
    # From top to bottom, and what does not fit is for this week.
    assert [(task.position, task.title) for task in shown.big3] == [
        (1, "Big 4"),
        (2, "Big 3"),
        (3, "Big 2"),
    ]
    assert titles(shown.this_week) == ["Prepare next week", "Big 1", "Write the talk"]
    assert titles(shown.next_week) == ["Write backup scripts"]
    assert titles(shown.later) == ["CFP PyCon", "Renew the library card"]
    assert titles(shown.doing) == ["Write the talk"]

    [started] = shown.doing
    assert (started.priority, started.state, started.column) == ("A", "doing", "in_progress")
    [library] = shown.quick
    assert library.labels == ["Home", "quick"]
    # The oldest card got the first number, and a task is as old as its card.
    assert (library.key, library.since) == ("FR-11", date(2026, 1, 17))
    assert shown.later[0].due_at == datetime(2027, 1, 17, 18, 30, tzinfo=UTC)


def test_finished_cards_become_finished_tasks(session: Session, home) -> None:
    export = Export()
    now_done = export.list("Done (9 Jan)", "2026-12-27")
    tail = export.card(now_done, "In this period", "2026-12-28T08:00")
    export.moved(tail, now_done, "2026-12-30T16:00")
    # The period ends on a day that is still to come.
    export.card(now_done, "Some time lately", "2026-12-28T08:00", dateLastActivity=None)
    before = export.list("Done (26 Dec)", "2026-12-13")
    export.card(before, "[B] In the last one", "2026-12-29T08:00")
    export.card(export.list("This Week"), "Still open", "2026-12-30T08:00")
    export.card(export.list("Doing"), "Ticked off", "2026-12-30T08:00", dueComplete=True)

    report = bring(session, export)

    assert outcomes(report) == {
        "Done (9 Jan)": {"done": 2},
        "Done (26 Dec)": {"done": 1},
        "This Week": {"this_week": 1},
        "Doing": {"done": 1},
    }
    assert [listed.guessed for listed in report.lists] == [1, 1, 0, 0]
    period = plan.plan_period(session, ADMIN, 0)
    assert {str(day.date): titles(day.items) for day in period.days} == {
        "2027-01-01": ["Some time lately"],
        "2026-12-30": ["In this period", "Ticked off"],
    }
    [last] = plan.plan_period(session, ADMIN, -1).days
    assert (str(last.date), titles(last.items)) == ("2026-12-26", ["In the last one"])
    # What was done in an earlier period does not fill the column.
    assert len(boards.board_columns(session, ADMIN, "FR").done) == 3
    [archived] = boards.list_archived_cards(session, ADMIN, "FR")
    assert archived.title == "In the last one"
    # A task is not younger than the day it was done on.
    assert archived.created_at == archived.completed_at == archived.archived_at
    # The short numbers are for what is still to do.
    assert ideas.get_idea(session, ADMIN, "FR-11").title == "Still open"


def test_the_list_of_a_new_period_is_empty(session: Session, home) -> None:
    export = Export()
    export.card(export.list("Done (23 Jan)"), "Archived", closed=True)
    export.list("Done (9 Jan)")
    export.card(export.list("This Week"), "Still open")

    assert outcomes(bring(session, export)) == {
        "Done (23 Jan)": {},
        "Done (9 Jan)": {},
        "This Week": {"this_week": 1},
    }


def test_an_import_can_be_repeated_for_new_cards(session: Session, home) -> None:
    export = Export()
    week = export.list("This Week")
    export.card(week, "First")
    bring(session, export)
    plan_writes.plan_tasks(session, ADMIN, [{"task": "11", "slot": "later"}])
    export.card(week, "Second")

    report = bring(session, export)

    assert outcomes(report) == {"This Week": {"here already": 1, "this_week": 1}}
    assert report.imported == 1
    shown = plan.personal_plan(session, ADMIN)
    # What became of the first one since is left alone.
    assert (titles(shown.later), titles(shown.this_week)) == (["First"], ["Second"])
    # Neither does a card come back in another project.
    projects.create_project(session, "OLD", "Old boards", workflow=Workflow.SIMPLE)
    assert bring(session, export, project="OLD").imported == 0


def test_a_card_can_stand_for_a_task_of_another_project(session: Session, home) -> None:
    projects.create_project(session, "PC", "PyCarinthia")
    for title in ("Contact the PSF", "Find a speaker"):
        ideas.create_idea(session, ADMIN, title, project_id="PC")
    plan_writes.plan_tasks(session, ADMIN, [{"task": "PC-2", "slot": "later"}])
    export = Export()
    focus = export.list("Today Focus (BIG 3)")
    export.card(focus, "Publish the post")
    psf = export.card(focus, "[A] PSF: Meetup account", desc="Board: PC-1")
    speaker = export.card(focus, "Ask Nina to speak", desc="Board: PC-2, not PC-99 or XY-1")

    with pytest.raises(BadRequest, match="no card nowhere1"):
        bring(session, export, same={"nowhere1": "PC-1"})
    session.rollback()
    looked = trello_import.import_board(session, ADMIN, export.read())
    session.rollback()
    assert looked.naming == [
        ("PSF: Meetup account", psf, "PC-1"),
        ("Ask Nina to speak", speaker, "PC-2"),
    ]

    same = {f"https://trello.com/c/{psf}/2-psf-meetup-account": "PC-1", speaker: "PC-2"}
    report = bring(session, export, same=same)

    assert report.stood_for == [("PSF: Meetup account", "PC-1"), ("Ask Nina to speak", "PC-2")]
    assert report.imported == 1
    shown = plan.personal_plan(session, ADMIN)
    assert [(task.position, task.key) for task in shown.big3] == [(1, "FR-11"), (2, "PC-1")]
    # It had a place already.
    assert [task.key for task in shown.later] == ["PC-2"]


def test_what_stays_in_trello_is_counted(session: Session, home) -> None:
    export = Export()
    export.card(export.list("Books"), "Read this")
    old = export.list("This week", closed=True)
    export.card(old, "In an archived list")
    week = export.list("This Week")
    export.card(week, "Archived", closed=True)
    export.card(week, "Discussed", badges={"comments": 3})
    export.card(export.list("Goals 2027"), "Run a marathon")
    export.list("Empty")

    rules = [("Goals*", Place.LATER), ("this week", Place.SKIP)]
    skipped = bring(session, export, rules=rules)
    assert outcomes(skipped) == {"Goals 2027": {"later": 1}}
    report = bring(session, export)

    assert outcomes(report) == {"This Week": {"this_week": 1}}
    assert report.unknown_lists == {"Books": 1, "Goals 2027": 1}
    assert (report.archived, report.comments) == (2, 3)


def test_only_a_simple_project_takes_a_board(session: Session) -> None:
    projects.create_project(session, "VP", "VibePod")
    with pytest.raises(BadRequest, match="Name a project"):
        bring(session, Export())
    session.rollback()
    with pytest.raises(Conflict, match="VP is a project for agents"):
        bring(session, Export(), project="VP")


def test_an_import_is_one_entry_in_the_activity_log(session: Session, home) -> None:
    export = Export()
    week = export.list("This Week")
    for number in range(120):
        export.card(week, f"Task {number}")
    bring(session, export)

    messages = session.exec(select(ActivityEventRow.message)).all()
    assert "Imported 120 cards from Trello: Frogs" in messages
    # It did not push out what was there.
    assert len(messages) < 10


# --- the command -----------------------------------------------------------------------


def command(db: Engine, export: Export, *options: str) -> str:
    return import_trello.run(
        import_trello.arguments().parse_args(options), export.json(), db, "admin"
    )


def test_the_command_shows_first_and_writes_when_told(session: Session, home, db: Engine) -> None:
    export = Export("Frogs Active")
    export.card(export.list("Next Week"), "Write backup scripts")
    done = export.list("Done (until 3 Oct)", "2026-09-20")
    export.card(done, "01.02.2026", "2026-10-01T08:00")
    export.card(done, "Write the slides", "2026-09-21T08:00")
    export.card(export.list("Books"), "Read this", badges={"comments": 1})
    options = ["--list", "B*=later"]

    shown = command(db, export, *options)

    assert shown == (
        "Frogs Active to FR Frogs, days in Europe/Vienna\n\n"
        "  Next Week           1 next week\n"
        "  Done (until 3 Oct)  1 done, by 3 Oct 2026\n"
        "  Books               1 later\n\n"
        '- "01.02.2026" in "Done (until 3 Oct)" is taken for 1 Oct 2026.\n'
        "- Comments that stay in Trello: 1.\n\n"
        "3 tasks to import. Add --write to do it."
    )
    count = select(func.count()).select_from(IdeaRow)
    assert session.exec(count).one() == 0
    session.rollback()

    assert command(db, export, *options, "--write").endswith("\nImported 3 tasks.")
    assert session.exec(count).one() == 3
    assert command(db, export).endswith("\nThere is nothing new to import.")


def test_the_command_plans_for_a_user(session: Session, db: Engine) -> None:
    mine = projects.create_project(session, "NB", "Nina's list", workflow=Workflow.SIMPLE)
    nina = add_user(session, "nina", mine.id)
    export = Export()
    export.card(export.list("BIG 5"), "Learn to juggle")

    command(db, export, "--project", "NB", "--user", "Nina", "--write")

    assert session.exec(select(PlanEntryRow.owner_user_id)).all() == [nina]
    access = user_access(nina, "nina", [mine.id])
    assert titles(plan.personal_plan(session, access).big5) == ["Learn to juggle"]
    with pytest.raises(NotFound, match="no active user otto"):
        command(db, export, "--user", "otto")


@pytest.mark.parametrize("option", ["Books=somewhere", "Books", "=later"])
def test_the_command_explains_a_wrong_place(home, db: Engine, option: str) -> None:
    with pytest.raises(BadRequest, match="no place somewhere|needs a name and a value"):
        command(db, Export(), "--list", option)
