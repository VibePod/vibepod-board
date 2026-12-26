"""Approvals that count only when the reviewer's agent isn't the implementer's."""

import pytest
from sqlmodel import Session

from vibepod_board.access import admin_access
from vibepod_board.enums import BoardColumn, ClaimMode, ReviewVerdict, RunOutcome
from vibepod_board.errors import Conflict
from vibepod_board.services import board, claims, ideas, projects, reviews, runs, workers

ADMIN = admin_access("admin")
RUNNER = "claude@laptop"
SAME = "claude-review@laptop"
OTHER = "codex-review@laptop"
SHA = "a" * 40


@pytest.fixture
def vp(session: Session):
    project = projects.create_project(session, "VP", "VibePod")
    for name, agent, mode in (
        (RUNNER, "claude", ClaimMode.IMPLEMENT),
        (SAME, "Claude", ClaimMode.REVIEW),
        (OTHER, "codex", ClaimMode.REVIEW),
    ):
        workers.register_worker(session, ADMIN, "VP", name, agent, "laptop", mode=mode)
    return project


def implemented(session: Session, project, title: str = "Feature"):
    """A task a claude worker implemented, reported and handed over at SHA."""
    task = ideas.create_idea(session, ADMIN, title=title, project_id=project.id)
    ideas.mark_ready(session, ADMIN, task.id)
    board.update_card(session, ADMIN, task.id, column=BoardColumn.PLANNED)
    claims.claim_task(session, ADMIN, "VP", RUNNER, task=task.id)
    runs.add_run_report(
        session, ADMIN, task.id, RunOutcome.DONE, worker_name=RUNNER, agent="claude"
    )
    claims.hand_over_task(session, ADMIN, task.id, RUNNER, branch_name="vp-1", head_sha=SHA)
    return task


def claim(session: Session, reviewer: str, task):
    return claims.claim_task(session, ADMIN, "VP", reviewer, mode=ClaimMode.REVIEW, task=task.id)


def test_new_projects_count_approvals_only_from_another_agent(session: Session, vp) -> None:
    assert vp.distinct_review_agents is True
    task = implemented(session, vp)

    with pytest.raises(Conflict, match="implemented with claude, and the project counts"):
        claim(session, SAME, task)

    claimed = claim(session, OTHER, task)
    assert claimed.claimed
    [open_review] = reviews.review_state(session, ADMIN, task.id).items
    assert (open_review.reviewer, open_review.agent) == (OTHER, "codex")
    reviews.submit_review(session, ADMIN, task.id, OTHER, ReviewVerdict.APPROVE, SHA, None)
    assert board.get_card(session, ADMIN, task.id).column == BoardColumn.PR_READY


def test_an_approval_from_the_implementers_agent_does_not_count(session: Session, vp) -> None:
    projects.update_project_settings(session, ADMIN, "VP", distinct_review_agents=False)
    projects.update_project_settings(session, ADMIN, "VP", required_approvals=2)
    task = implemented(session, vp)
    claim(session, SAME, task)
    reviews.submit_review(session, ADMIN, task.id, SAME, ReviewVerdict.APPROVE, SHA, None)
    assert reviews.review_state(session, ADMIN, task.id).approvals == 1

    # Turned on, the same-agent approval stops counting, so one more is needed.
    projects.update_project_settings(session, ADMIN, "VP", distinct_review_agents=True)
    projects.update_project_settings(session, ADMIN, "VP", required_approvals=1)
    listed = reviews.review_state(session, ADMIN, task.id)
    assert (listed.approvals, listed.approved_by) == (0, [])
    assert board.get_card(session, ADMIN, task.id).column == BoardColumn.REVIEW

    # Turned off again, it counts, and the task moves on at once.
    projects.update_project_settings(session, ADMIN, "VP", distinct_review_agents=False)
    assert board.get_card(session, ADMIN, task.id).column == BoardColumn.PR_READY


def test_without_a_reported_implementer_every_approval_counts(session: Session, vp) -> None:
    task = ideas.create_idea(session, ADMIN, title="Handed over by hand", project_id=vp.id)
    ideas.mark_ready(session, ADMIN, task.id)
    board.update_card(session, ADMIN, task.id, column=BoardColumn.PLANNED)
    claims.claim_task(session, ADMIN, "VP", RUNNER, task=task.id)
    claims.hand_over_task(session, ADMIN, task.id, RUNNER, branch_name="vp-1", head_sha=SHA)

    assert claim(session, SAME, task).claimed
    reviews.submit_review(session, ADMIN, task.id, SAME, ReviewVerdict.APPROVE, SHA, None)
    assert board.get_card(session, ADMIN, task.id).column == BoardColumn.PR_READY
