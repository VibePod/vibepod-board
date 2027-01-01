"""Simple projects: To do, Doing and Done, without refinement and without workers."""

from datetime import UTC, datetime

import pytest
from conftest import add_user, as_user, call, login
from fastapi.testclient import TestClient
from sqlmodel import Session

from vibepod_board.access import admin_access
from vibepod_board.bundle import parse_project_bundle
from vibepod_board.enums import BoardColumn, IdeaStatus, Workflow
from vibepod_board.errors import Conflict
from vibepod_board.services import (
    board,
    claims,
    github_sync,
    ideas,
    project_workflow,
    projects,
    tokens,
    transfer,
    workers,
)

ADMIN = admin_access("admin")


@pytest.fixture
def home(session: Session):
    return projects.create_project(session, "FR", "Frogs", workflow=Workflow.SIMPLE)


@pytest.fixture
def app(session: Session):
    return projects.create_project(session, "APP", "Application")


def column_of(session: Session, task) -> str:
    return board.get_card(session, ADMIN, task.id).column


def test_projects_keep_the_agents_workflow_unless_told_otherwise(
    client: TestClient, session: Session, app
) -> None:
    login(client)
    assert app.workflow == "agents"
    created = client.post(
        "/api/projects", json={"key": "FR", "title": "Frogs", "workflow": "simple"}
    ).json()["item"]
    assert created["workflow"] == "simple"
    task = ideas.create_idea(session, ADMIN, "Not refined yet", project_id=app.id)
    assert task.status == IdeaStatus.IDEA
    assert board.list_cards(session, ADMIN, app.id) == []


def test_a_new_task_is_on_the_board_at_once(session: Session, home) -> None:
    task = ideas.create_idea(session, ADMIN, "Water the plants", project_id=home.id)

    assert task.status == IdeaStatus.READY
    assert column_of(session, task) == "ready"


def test_an_imported_github_issue_is_on_the_board_at_once(session: Session, home) -> None:
    result = github_sync.upsert_issue(
        session,
        ADMIN,
        repository="nezhar/frogs",
        number=3,
        url="https://github.com/nezhar/frogs/issues/3",
        title="From GitHub",
        state="open",
        remote_updated_at=datetime(2027, 1, 1, tzinfo=UTC),
        project_id=home.id,
    )

    assert column_of(session, result.item) == "ready"


def test_refining_a_task_does_not_take_it_back_to_refinement(session: Session, home) -> None:
    task = ideas.create_idea(session, ADMIN, "Water the plants", project_id=home.id)

    updated = ideas.update_idea(session, ADMIN, task.id, details="Twice a week.", status="idea")

    assert updated.status == IdeaStatus.READY
    assert column_of(session, task) == "ready"


@pytest.mark.parametrize("column", ["planned", "review", "pr_ready"])
def test_refuses_the_columns_of_the_agents_workflow(
    client: TestClient, session: Session, home, column: str
) -> None:
    task = ideas.create_idea(session, ADMIN, "Water the plants", project_id=home.id)
    login(client)

    refused = client.patch(f"/api/board/{task.id}", json={"column": column})

    assert refused.status_code == 409
    assert "FR is a simple project" in refused.json()["error"]
    for allowed in ("in_progress", "done", "ready"):
        moved = client.patch(f"/api/board/{task.id}", json={"column": allowed})
        assert moved.status_code == 200, moved.text


def test_a_dropped_task_leaves_the_board_and_can_come_back(session: Session, home) -> None:
    task = ideas.create_idea(session, ADMIN, "Water the plants", project_id=home.id)

    ideas.update_idea(session, ADMIN, task.id, status="denied")
    assert board.list_cards(session, ADMIN, home.id) == []

    ideas.update_idea(session, ADMIN, task.id, status="ready")
    assert column_of(session, task) == "ready"


def test_an_open_task_cannot_leave_the_board_another_way(session: Session, home) -> None:
    task = ideas.create_idea(session, ADMIN, "Water the plants", project_id=home.id)

    with pytest.raises(Conflict, match="always on the board"):
        ideas.update_idea(session, ADMIN, task.id, on_board=False)
    with pytest.raises(Conflict, match="always on the board"):
        ideas.set_board_availability(session, ADMIN, task.id, False)


def test_workers_stay_out(session: Session, home) -> None:
    with pytest.raises(Conflict, match="workers can't work in it"):
        workers.register_worker(session, ADMIN, home.id, "Runner::laptop")
    with pytest.raises(Conflict, match="workers can't work in it"):
        claims.claim_task(session, ADMIN, home.id, "Runner::laptop")


def test_going_simple_moves_the_cards_and_brings_every_open_task(session: Session, app) -> None:
    def task(title: str, column: BoardColumn | None = None):
        created = ideas.create_idea(session, ADMIN, title, project_id=app.id)
        if column is not None:
            ideas.mark_ready(session, ADMIN, created.id)
            board.move_card(session, ADMIN, created.id, column)
        return created

    tasks = {column: task(column, BoardColumn(column)) for column in BoardColumn}
    unrefined = task("idea")
    denied = task("denied")
    denied_on_board = task("denied on the board", BoardColumn.PLANNED)
    for dropped in (denied, denied_on_board):
        ideas.update_idea(session, ADMIN, dropped.id, status="denied")

    project = project_workflow.set_workflow(session, ADMIN, "APP", Workflow.SIMPLE)

    assert project.workflow == "simple"
    assert {column.value: column_of(session, item) for column, item in tasks.items()} == {
        "ready": "ready",
        "planned": "ready",
        "in_progress": "in_progress",
        "review": "in_progress",
        "pr_ready": "in_progress",
        "done": "done",
    }
    assert column_of(session, unrefined) == "ready"
    assert ideas.get_idea(session, ADMIN, unrefined.id).status == IdeaStatus.READY
    assert ideas.get_idea(session, ADMIN, denied.id).status == IdeaStatus.DENIED
    assert len(board.list_cards(session, ADMIN, app.id)) == len(tasks) + 1

    # Going back moves nothing.
    project_workflow.set_workflow(session, ADMIN, "APP", Workflow.AGENTS)
    assert column_of(session, tasks[BoardColumn.REVIEW]) == "in_progress"
    board.move_card(session, ADMIN, tasks[BoardColumn.REVIEW].id, BoardColumn.REVIEW)


def test_a_task_added_during_the_switch_gets_its_card(
    session: Session, app, monkeypatch: pytest.MonkeyPatch
) -> None:
    next_task_number = ideas.next_task_number

    def after_the_switch(inner: Session, project_id: str) -> int:
        # The switch has the project's lock first, so the new task waits for it here.
        with Session(inner.get_bind()) as other:
            project_workflow.set_workflow(other, ADMIN, project_id, Workflow.SIMPLE)
        return next_task_number(inner, project_id)

    monkeypatch.setattr(ideas, "next_task_number", after_the_switch)
    task = ideas.create_idea(session, ADMIN, "Just in time", project_id=app.id)

    assert task.status == IdeaStatus.READY
    assert column_of(session, task) == "ready"


def test_going_simple_waits_for_the_workers(session: Session, app) -> None:
    task = ideas.create_idea(session, ADMIN, "Claimed", project_id=app.id)
    ideas.mark_ready(session, ADMIN, task.id)
    board.move_card(session, ADMIN, task.id, BoardColumn.PLANNED)
    claims.claim_task(session, ADMIN, app.id, "Runner::laptop")

    with pytest.raises(Conflict, match="tasks are claimed"):
        project_workflow.set_workflow(session, ADMIN, "APP", Workflow.SIMPLE)

    assert column_of(session, task) == "in_progress"


def test_a_user_changes_the_workflow_of_their_own_projects_only(
    client: TestClient, session: Session, app, home
) -> None:
    add_user(session, "rebecca", app.id)
    browser = as_user(client, "rebecca")

    changed = browser.put(f"/api/projects/{app.id}/workflow", json={"workflow": "simple"})
    assert changed.json()["item"]["workflow"] == "simple"
    refused = browser.put(f"/api/projects/{home.id}/workflow", json={"workflow": "agents"})
    assert refused.status_code == 403


async def test_agents_switch_it_through_mcp(server_url: str, session: Session, app) -> None:
    token = tokens.create_token(session, "Planner", [app.id]).token

    changed = await call(
        server_url, token, "update_project_settings", projectId="APP", workflow="simple"
    )

    assert changed["item"]["workflow"] == "simple"


def test_the_workflow_goes_along_with_an_export(session: Session, home) -> None:
    ideas.create_idea(session, ADMIN, "Water the plants", project_id=home.id)
    data = transfer.export_project(session, home.id).model_dump(mode="json")
    assert data["bundleVersion"] == 7
    projects.update_project(session, home.id, key="OLD")
    project_workflow.set_workflow(session, ADMIN, "OLD", Workflow.AGENTS)
    data["project"]["key"] = "OLD"

    imported = transfer.import_project(session, parse_project_bundle(data), replace_existing=True)

    assert imported.item.workflow == "simple"


def test_a_bundle_cannot_put_cards_where_a_simple_project_hides_them(
    session: Session, home
) -> None:
    ideas.create_idea(session, ADMIN, "Water the plants", project_id=home.id)
    data = transfer.export_project(session, home.id).model_dump(mode="json")
    with pytest.raises(ValueError, match="requires bundleVersion 7"):
        parse_project_bundle({**data, "bundleVersion": 6})

    data["boardCards"][0]["column"] = "review"
    with pytest.raises(ValueError, match="a column a simple project does not have"):
        parse_project_bundle(data)
