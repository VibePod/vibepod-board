"""The personal plan over REST and MCP: what the board's own pages and an agent see."""

from datetime import UTC, datetime, timedelta

import pytest
from conftest import add_user, as_user, call, login
from fastapi.testclient import TestClient
from fastmcp.exceptions import ToolError
from sqlmodel import Session

from vibepod_board.access import admin_access
from vibepod_board.enums import BoardColumn, Workflow
from vibepod_board.services import (
    board,
    documents,
    ideas,
    plan_writes,
    planner,
    projects,
    tokens,
)

ADMIN = admin_access("admin")


@pytest.fixture
def home(session: Session):
    project = projects.create_project(session, "FR", "Frogs", workflow=Workflow.SIMPLE)
    planner.update_settings(session, ADMIN, time_zone="Europe/Vienna", project="FR")
    return project


@pytest.fixture
def app(session: Session):
    return projects.create_project(session, "VP", "VibePod")


def send(client: TestClient, path: str, *items: dict, status: int = 200) -> dict:
    response = client.post(f"/api/plan/{path}", json={"items": list(items)})
    assert response.status_code == status, response.text
    return response.json()


def test_the_pages_read_and_change_the_plan(client: TestClient, home) -> None:
    login(client)

    added = send(
        client,
        "tasks",
        {"title": "Clean mailbox", "slot": "big3", "details": "- [ ] Inbox", "priority": "B"},
        {"title": "Read the book"},
        status=201,
    )
    assert [item["key"] for item in added["items"]] == ["FR-11", "FR-12"]
    [first] = added["plan"]["big3"]
    assert first["position"] == 1
    assert first["steps"] == [{"text": "Inbox", "done": False}]
    assert added["plan"]["freeBig3"] == [2, 3]

    moved = send(client, "moves", {"task": "FR-12", "slot": "big3", "position": 3})
    assert [task["key"] for task in moved["plan"]["big3"]] == ["FR-11", "FR-12"]

    done = send(client, "states", {"task": "3", "state": "done"})
    assert done["items"][0]["state"] == "done"
    assert done["plan"]["doneToday"] == 1

    plan = client.get("/api/plan").json()
    assert plan == done["plan"]
    period = client.get("/api/plan/period").json()
    assert [item["key"] for day in period["days"] for item in day["items"]] == ["FR-12"]
    assert client.get("/api/plan/period?offset=-1").json()["done"] == 0
    assert client.get("/api/plan/period?offset=1").status_code == 400


def test_one_task_comes_with_its_text_and_its_notes(
    client: TestClient, session: Session, home, app
) -> None:
    login(client)
    added = send(
        client,
        "tasks",
        {"title": "Publish", "slot": "big3", "details": "Why\n- [ ] Set the date"},
        {"title": "Elsewhere"},
        status=201,
    )
    task_id, other_id = (item["id"] for item in added["items"])
    for title, linked in (("Outline", [task_id, other_id]), ("Unrelated", [other_id])):
        documents.create_document(
            session, ADMIN, title=title, project_id=home.id, linked_idea_ids=linked
        )

    for name in ("FR-11", "1", task_id):
        page = client.get(f"/api/plan/tasks/{name}").json()
        assert (page["task"]["key"], page["task"]["position"]) == ("FR-11", 1)
        assert page["idea"]["details"].startswith("Why")
        assert [note["title"] for note in page["notes"]] == ["Outline"]

    # A token without the permission for documents gets the task, but not the notes.
    created = tokens.create_token(session, "Reader", [home.id], {"tasks": "read"})
    page = TestClient(client.app).get(
        "/api/plan/tasks/FR-11", headers={"Authorization": f"Bearer {created.token}"}
    )
    assert page.json()["notes"] == []
    client.patch("/api/ideas/FR-12", json={"status": "denied"})
    gone = client.get("/api/plan/tasks/FR-12")
    assert (gone.status_code, gone.json()["error"]) == (404, "Task not found: FR-12 was dropped")


def test_a_full_big3_answers_409_with_its_tasks(client: TestClient, home) -> None:
    login(client)
    send(
        client,
        "tasks",
        *({"title": title, "slot": "big3"} for title in ("One", "Two", "Three")),
        {"title": "Four"},
        status=201,
    )

    refused = client.post("/api/plan/moves", json={"items": [{"task": "14", "slot": "big3"}]})

    assert refused.status_code == 409
    assert "1: FR-11 One, 2: FR-12 Two, 3: FR-13 Three" in refused.json()["error"]
    swapped = send(client, "moves", {"task": "14", "slot": "big3", "replace": "2"})
    assert [task["title"] for task in swapped["plan"]["big3"]] == ["One", "Four", "Three"]


def test_wrong_input_is_refused(client: TestClient, home) -> None:
    login(client)
    for path, item in (
        ("moves", {"task": "FR-1", "slot": "left_over"}),
        ("moves", {"task": "FR-1", "slot": "big3", "position": 4}),
        ("moves", {"task": " ", "slot": "later"}),
        ("states", {"task": "FR-1", "state": "paused"}),
        ("tasks", {"title": ""}),
    ):
        response = client.post(f"/api/plan/{path}", json={"items": [item]})
        assert response.status_code == 400, item
    assert client.post("/api/plan/moves", json={"items": []}).status_code == 400


def test_everybody_plans_for_themselves(client: TestClient, session: Session, home, app) -> None:
    assert client.get("/api/plan").status_code == 401
    add_user(session, "rebecca", app.id)
    rebecca = as_user(client, "rebecca")

    send(rebecca, "tasks", {"title": "Write docs", "project": "VP", "slot": "big3"}, status=201)

    assert [task["key"] for task in rebecca.get("/api/plan").json()["big3"]] == ["VP-1"]
    login(client)
    assert client.get("/api/plan").json()["big3"] == []


def test_settings_are_for_people_and_not_for_tokens(
    client: TestClient, session: Session, home, app
) -> None:
    created = tokens.create_token(session, "Phone", [home.id])
    bearer = {"Authorization": f"Bearer {created.token}"}
    nobody = TestClient(client.app)
    assert nobody.get("/api/plan", headers=bearer).json()["settings"]["project"]["key"] == "FR"
    refused = nobody.patch("/api/plan/settings", json={"periodDays": 7}, headers=bearer)
    assert refused.status_code == 403

    login(client)
    changed = client.patch(
        "/api/plan/settings",
        json={"timeZone": "America/New_York", "periodEnd": "2027-01-16", "project": "VP"},
    )
    assert changed.json()["item"] == {
        "timeZone": "America/New_York",
        "periodDays": 14,
        "periodEnd": "2027-01-16",
        "project": {"id": app.id, "key": "VP", "title": "VibePod"},
    }
    assert client.patch("/api/plan/settings", json={"timeZone": "Moon"}).status_code == 400


async def test_a_check_in_takes_three_calls(server_url: str, session: Session, home, app) -> None:
    ideas.create_idea(session, ADMIN, "Report errors as text", project_id=app.id)
    ideas.mark_ready(session, ADMIN, "VP-1")
    board.move_card(session, ADMIN, "VP-1", BoardColumn.PR_READY)
    yesterday = datetime.now(UTC) - timedelta(days=1)
    plan_writes.add_tasks(
        session,
        ADMIN,
        [
            {
                "title": "Publish part 2",
                "slot": "big3",
                "priority": "A",
                "due_at": yesterday,
                "details": "- [x] Copy it\n- [ ] Set the date",
            },
            {"title": "Clean mailbox", "slot": "big3"},
            *({"title": f"Quick {number}", "labels": ["quick"]} for number in range(4)),
        ],
    )
    token = tokens.create_token(session, "Assistant", [home.id, app.id]).token

    today = await call(server_url, token, "get_today")

    first, second = today["big3"]
    assert first["number"] == 1
    assert (first["key"], first["title"], first["state"]) == ("FR-11", "Publish part 2", "todo")
    assert (first["steps"], first["nextStep"], first["daysLate"]) == (
        "1 of 2 done",
        "Set the date",
        1,
    )
    # On the owner's clock, so nobody has to convert it.
    assert first["due"][-6:] in ("+01:00", "+02:00")
    assert second["key"] == "FR-12"
    assert today["freeBig3"] == [3]
    assert today["timeZone"] == "Europe/Vienna"
    assert today["personalProject"] == "FR"
    assert [(task["key"], task["need"]) for task in today["needsYou"]] == [("VP-1", "pull_request")]
    assert (len(today["quick"]), today["quickTotal"]) == (3, 4)
    assert "thisWeek" not in today
    # No record ids, which an agent would only carry around.
    assert home.id not in str(today)

    # "2 is done, 13 is in progress", with a number as a number.
    said = await call(
        server_url,
        token,
        "set_task_state",
        items=[{"task": 2, "state": "done"}, {"task": "13", "state": "doing"}],
    )
    assert [(task["key"], task["state"]) for task in said["tasks"]] == [
        ("FR-12", "done"),
        ("FR-13", "doing"),
    ]
    assert said["freeBig3"] == [2, 3]

    planned = await call(
        server_url,
        token,
        "plan_tasks",
        items=[{"task": "VP-1", "slot": "big3"}, {"task": "14", "slot": "later"}],
    )
    assert [(task["number"], task["key"]) for task in planned["big3"]] == [
        (1, "FR-11"),
        (2, "VP-1"),
    ]


async def test_an_agent_adds_tasks_and_reads_a_period(
    server_url: str, session: Session, home
) -> None:
    token = tokens.create_token(session, "Assistant", [home.id]).token

    added = await call(
        server_url,
        token,
        "add_tasks",
        items=[
            {"title": "Grass for the cats", "state": "done"},
            {"title": "Ask a speaker", "dueAt": "2030-01-07", "slot": "next_week"},
        ],
    )

    assert [task["key"] for task in added["tasks"]] == ["FR-11", "FR-12"]
    assert added["tasks"][1]["due"] == "2030-01-07T23:59+01:00"
    everything = await call(server_url, token, "get_today", full=True)
    assert [task["key"] for task in everything["nextWeek"]] == ["FR-12"]
    assert (everything["big5"], everything["laterTotal"]) == ([], 0)
    period = await call(server_url, token, "get_period")
    assert period["done"] == 1
    assert period["days"][0]["done"] == ["FR-11 Grass for the cats"]
    assert period["leftOver"] == []
    earlier = await call(server_url, token, "get_period", period=-1)
    assert earlier["done"] == 0
    assert "leftOver" not in earlier
    with pytest.raises(ToolError, match="BIG 3 has a task|There is no task 2 in BIG 3"):
        await call(server_url, token, "set_task_state", items=[{"task": "2", "state": "done"}])
