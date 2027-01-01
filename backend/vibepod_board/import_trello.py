"""`python -m vibepod_board.import_trello < board.json`: brings a Trello board over.

Shows what would happen, and only does it with `--write`.
"""

import argparse
import sys
from datetime import date

from sqlalchemy import Engine
from sqlmodel import Session

from vibepod_board.access import AdminAccess, UserAccess, admin_access, user_access
from vibepod_board.config import get_settings
from vibepod_board.db import create_db_engine
from vibepod_board.errors import BadRequest, BoardError, NotFound
from vibepod_board.services import users
from vibepod_board.services.trello_import import (
    DONE,
    ImportReport,
    ListReport,
    Place,
    Rule,
    import_board,
)
from vibepod_board.trello import read_board

_WHERE = {
    "big3": "BIG 3",
    "big5": "BIG 5",
    "this_week": "this week",
    "next_week": "next week",
}


def arguments() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m vibepod_board.import_trello",
        description="Imports a Trello board from its JSON export, read from standard input. "
        "Without --write it only shows what would happen.",
    )
    parser.add_argument(
        "--project",
        metavar="KEY",
        help="the simple project the cards go to (default: your personal project)",
    )
    parser.add_argument(
        "--user", metavar="NAME", help="whose plan the cards go to (default: the admin's)"
    )
    parser.add_argument(
        "--list",
        action="append",
        default=[],
        metavar="NAME=PLACE",
        help="what the cards of a list become; * in the name stands for any text. "
        f"Places: {', '.join(Place)}",
    )
    parser.add_argument(
        "--task",
        action="append",
        default=[],
        metavar="CARD=KEY",
        help="a card, by its link, that is the same work as a task of the board: the task gets "
        "its place, and the card is not imported",
    )
    parser.add_argument("--write", action="store_true", help="import, instead of only showing")
    return parser


def _pair(given: str, option: str) -> tuple[str, str]:
    name, _, value = given.rpartition("=")
    if not name.strip() or not value.strip():
        raise BadRequest(f"{option} needs a name and a value: {given}")
    return name.strip(), value.strip()


def _rule(given: str) -> Rule:
    name, place = _pair(given, "--list")
    if place not in set(Place):
        raise BadRequest(f"There is no place {place}; it is one of {', '.join(Place)}")
    return name, Place(place)


def _access(session: Session, username: str | None, admin: str) -> AdminAccess | UserAccess:
    if username is None:
        return admin_access(admin)
    user = users.active_user(session, username)
    if user is None:
        raise NotFound(f"There is no active user {username}")
    return user_access(user.id, user.username, user.project_ids)


def _day(day: date) -> str:
    return f"{day.day} {day:%b %Y}"


def _outcome(listed: ListReport) -> str:
    parts = [f"{count} {_WHERE.get(where, where)}" for where, count in listed.went.items()]
    if listed.went[DONE] and listed.last_day:
        parts.append(f"by {_day(listed.last_day)}")
    if listed.guessed:
        parts.append(f"{listed.guessed} on a guessed day")
    return ", ".join(parts) or "-"


def _hints(report: ImportReport) -> list[str]:
    hints = []
    if unknown := report.unknown_lists:
        names = ", ".join(f'"{name}" ({count})' for name, count in unknown.items())
        hints.append(
            f"These lists have no place, so their cards stay out: {names}. Give one a place "
            f'with --list "{next(iter(unknown))}=later".'
        )
    for name, written, day in report.corrected:
        taken = f"is taken for {_day(day)}" if day else "is not near that period and not used"
        hints.append(f'"{written}" in "{name}" {taken}.')
    for title, link, key in report.naming:
        hints.append(f'"{title}" names {key}. If it is the same work, add --task {link}={key}.')
    for title, key in report.stood_for:
        hints.append(f'"{title}" is {key} and is not imported.')
    if report.archived:
        hints.append(f"Archived cards that stay out: {report.archived}.")
    if report.comments:
        hints.append(f"Comments that stay in Trello: {report.comments}.")
    return hints


def _summary(count: int, written: bool) -> str:
    if count == 0:
        return "There is nothing new to import."
    tasks = "1 task" if count == 1 else f"{count} tasks"
    return f"Imported {tasks}." if written else f"{tasks} to import. Add --write to do it."


def describe(report: ImportReport, written: bool) -> str:
    project = report.project
    width = max((len(listed.name) for listed in report.lists), default=0)
    lines = [f"{report.board} to {project.key} {project.title}, days in {report.time_zone}", ""]
    lines += [f"  {listed.name:<{width}}  {_outcome(listed)}" for listed in report.lists]
    if hints := _hints(report):
        lines += ["", *(f"- {hint}" for hint in hints)]
    lines += ["", _summary(report.imported, written)]
    return "\n".join(lines)


def run(options: argparse.Namespace, export: bytes | str, engine: Engine, admin: str) -> str:
    board = read_board(export)
    with Session(engine, expire_on_commit=False) as session:
        report = import_board(
            session,
            _access(session, options.user, admin),
            board,
            project=options.project,
            rules=[_rule(given) for given in options.list],
            same=dict(_pair(given, "--task") for given in options.task),
        )
        if options.write:
            session.commit()
        else:
            session.rollback()
    return describe(report, options.write)


def main() -> int:
    parser = arguments()
    options = parser.parse_args()
    if sys.stdin.isatty():
        parser.error("pass the JSON export of the Trello board on standard input")
    settings = get_settings()
    engine = create_db_engine(settings.sqlalchemy_url, pool_size=1)
    try:
        print(run(options, sys.stdin.buffer.read(), engine, settings.admin_username))
    except BoardError as error:
        print(error.message, file=sys.stderr)
        return 1
    finally:
        engine.dispose()
    return 0


if __name__ == "__main__":
    sys.exit(main())
