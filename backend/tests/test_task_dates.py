"""Priority and dates on tasks, and when a card was done."""

from datetime import UTC, datetime, timedelta

import pytest
from conftest import call, login
from fastapi.testclient import TestClient
from sqlmodel import Session

from vibepod_board.access import admin_access
from vibepod_board.bundle import parse_project_bundle
from vibepod_board.enums import BoardColumn
from vibepod_board.errors import BadRequest
from vibepod_board.schemas import now
from vibepod_board.services import board, ideas, projects, tokens, transfer

ADMIN = admin_access("admin")
DUE = datetime(2027, 1, 6, 16, 30, tzinfo=UTC)
CLOSES = datetime(2027, 1, 8, 11, 0, tzinfo=UTC)


@pytest.fixture
def app(session: Session):
    return projects.create_project(session, "APP", "Application")


def on_board(session: Session, project, title: str = "Send the proposal", **fields):
    task = ideas.create_idea(session, ADMIN, title, project_id=project.id, **fields)
    ideas.mark_ready(session, ADMIN, task.id)
    return task


def test_a_task_carries_priority_and_dates_until_they_are_cleared(
    client: TestClient, session: Session, app
) -> None:
    login(client)
    created = client.post(
        "/api/ideas",
        json={
            "projectId": app.id,
            "title": "Send the proposal",
            "priority": "A",
            # Any offset will do; the board answers in UTC.
            "dueAt": "2027-01-06T17:30:00+01:00",
            "closesAt": "2027-01-08T11:00:00Z",
        },
    ).json()["item"]

    assert created["priority"] == "A"
    assert created["dueAt"] == "2027-01-06T16:30:00.000Z"
    assert created["closesAt"] == "2027-01-08T11:00:00.000Z"

    path = f"/api/ideas/{created['id']}"
    moved = client.patch(path, json={"dueAt": "2027-01-07T09:00:00Z"}).json()["item"]
    assert moved["dueAt"] == "2027-01-07T09:00:00.000Z"
    assert moved["priority"] == "A"

    cleared = client.patch(path, json={"priority": "", "dueAt": "", "closesAt": ""}).json()["item"]
    assert not {"priority", "dueAt", "closesAt"} & set(cleared)


@pytest.mark.parametrize(
    "fields", [{"priority": "D"}, {"dueAt": "tomorrow"}, {"dueAt": "2027-01-06T17:30:00"}]
)
def test_refuses_what_is_not_a_priority_or_a_moment(
    client: TestClient, session: Session, app, fields: dict[str, str]
) -> None:
    login(client)
    response = client.post("/api/ideas", json={"projectId": app.id, "title": "Task", **fields})
    assert response.status_code == 400


def test_a_card_shows_the_priority_and_dates_of_its_task(session: Session, app) -> None:
    task = on_board(session, app, priority="B", due_at=DUE)

    card = board.get_card(session, ADMIN, task.id)
    assert (card.priority, card.due_at, card.closes_at) == ("B", DUE, None)

    ideas.update_idea(session, ADMIN, task.id, priority="A", closes_at=CLOSES)
    [card] = board.list_cards(session, ADMIN)
    assert (card.priority, card.due_at, card.closes_at) == ("A", DUE, CLOSES)


def test_done_records_when_and_leaving_it_forgets(session: Session, app) -> None:
    task = on_board(session, app)
    before = now()

    done = board.move_card(session, ADMIN, task.id, BoardColumn.DONE)
    assert done.completed_at is not None
    assert before <= done.completed_at <= now()

    # Editing a done card leaves the moment alone.
    edited = board.update_card(session, ADMIN, task.id, details="Sent by mail.")
    assert edited.completed_at == done.completed_at

    again = board.move_card(session, ADMIN, task.id, BoardColumn.IN_PROGRESS)
    assert again.completed_at is None


def test_work_can_be_logged_for_an_earlier_day(session: Session, app) -> None:
    task = on_board(session, app)
    yesterday = now() - timedelta(days=1)

    done = board.update_card(
        session, ADMIN, task.id, column=BoardColumn.DONE, completed_at=yesterday
    )
    assert done.completed_at == yesterday

    earlier = yesterday - timedelta(days=2)
    assert board.update_card(session, ADMIN, task.id, completed_at=earlier).completed_at == earlier


def test_refuses_a_completion_date_that_makes_no_sense(session: Session, app) -> None:
    task = on_board(session, app)
    with pytest.raises(BadRequest, match="Only a card in the done column"):
        board.update_card(session, ADMIN, task.id, completed_at=now())
    with pytest.raises(BadRequest, match="in the future"):
        board.update_card(
            session,
            ADMIN,
            task.id,
            column=BoardColumn.DONE,
            completed_at=now() + timedelta(days=1),
        )
    # A refused write changes nothing.
    assert board.get_card(session, ADMIN, task.id).column == BoardColumn.READY


def test_compact_records_name_priority_and_dates(client: TestClient, session: Session, app) -> None:
    task = on_board(session, app, priority="A", due_at=DUE, closes_at=CLOSES)
    board.move_card(session, ADMIN, task.id, BoardColumn.DONE)
    login(client)

    [idea] = client.get("/api/ideas", params={"view": "compact"}).json()["items"]
    assert (idea["priority"], idea["dueAt"], idea["closesAt"]) == (
        "A",
        "2027-01-06T16:30:00.000Z",
        "2027-01-08T11:00:00.000Z",
    )
    [card] = client.get("/api/board", params={"view": "compact"}).json()["columns"]["done"]
    assert (card["priority"], card["dueAt"]) == ("A", "2027-01-06T16:30:00.000Z")
    assert "completedAt" in card


async def test_agents_set_them_through_mcp(server_url: str, session: Session, app) -> None:
    token = tokens.create_token(session, "Planner", [app.id]).token

    created = await call(
        server_url,
        token,
        "create_idea",
        title="Send the proposal",
        priority="A",
        dueAt="2027-01-06T17:30:00+01:00",
    )
    assert created["item"]["priority"] == "A"
    assert created["item"]["dueAt"] == "2027-01-06T16:30:00.000Z"

    updated = await call(
        server_url,
        token,
        "update_idea",
        id="APP-1",
        dueAt="",
        closesAt="2027-01-08T11:00:00Z",
        status="ready",
    )
    assert "dueAt" not in updated["item"]
    assert updated["item"]["closesAt"] == "2027-01-08T11:00:00.000Z"

    done = await call(
        server_url,
        token,
        "update_board_card",
        id="APP-1",
        column="done",
        completedAt="2026-12-31T18:00:00+01:00",
    )
    assert done["item"]["completedAt"] == "2026-12-31T17:00:00.000Z"


def _exported(session: Session, app) -> dict:
    return transfer.export_project(session, app.id).model_dump(mode="json")


def test_they_survive_export_and_import(session: Session, app) -> None:
    task = on_board(session, app, priority="A", due_at=DUE, closes_at=CLOSES)
    finished = now() - timedelta(days=3)
    board.update_card(session, ADMIN, task.id, column=BoardColumn.DONE, completed_at=finished)

    data = _exported(session, app)
    assert data["bundleVersion"] >= 6
    # The card reads them from its task, so only the task carries them.
    assert "priority" not in data["boardCards"][0]
    transfer.import_project(session, parse_project_bundle(data), replace_existing=True)

    idea = ideas.get_idea(session, ADMIN, task.id)
    assert (idea.priority, idea.due_at, idea.closes_at) == ("A", DUE, CLOSES)
    assert board.get_card(session, ADMIN, task.id).completed_at == finished


def test_an_older_bundle_gives_done_cards_the_closest_moment_it_holds(
    session: Session, app
) -> None:
    task = on_board(session, app)
    board.move_card(session, ADMIN, task.id, BoardColumn.DONE)
    board.archive_card(session, ADMIN, task.id)
    data = _exported(session, app)
    data["bundleVersion"] = 5
    data["project"].pop("workflow", None)
    with pytest.raises(ValueError, match="require bundleVersion 6"):
        parse_project_bundle(data)
    [card] = data["boardCards"]
    del card["completedAt"]

    transfer.import_project(session, parse_project_bundle(data), replace_existing=True)

    imported = board.get_card(session, ADMIN, task.id)
    assert imported.completed_at == imported.archived_at
