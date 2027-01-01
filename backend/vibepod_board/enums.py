from enum import StrEnum


class IdeaStatus(StrEnum):
    IDEA = "idea"
    REFINING = "refining"
    READY = "ready"
    DENIED = "denied"


class Priority(StrEnum):
    """How important a task is; A comes first."""

    A = "A"
    B = "B"
    C = "C"


class BoardColumn(StrEnum):
    READY = "ready"
    PLANNED = "planned"
    IN_PROGRESS = "in_progress"
    REVIEW = "review"
    PR_READY = "pr_ready"
    DONE = "done"


class Workflow(StrEnum):
    """How a project works, and so which columns its board has."""

    # Agents and workers: refine, plan, implement, review, open a pull request.
    AGENTS = "agents"
    # To do, Doing and Done, for work people do themselves.
    SIMPLE = "simple"


class TaskState(StrEnum):
    """How far a task is, as its personal plan shows it, whatever columns its project has."""

    # Not started: no card yet, or a card in Ready or Planned.
    TODO = "todo"
    # In progress, in Review or in PR ready.
    DOING = "doing"
    DONE = "done"


class PlanSlot(StrEnum):
    """Where a task is in somebody's personal plan: when they mean to do it."""

    # The up to three tasks that count now. Each has a number, 1 to 3.
    BIG3 = "big3"
    # The up to five that come next.
    BIG5 = "big5"
    THIS_WEEK = "this_week"
    NEXT_WEEK = "next_week"
    # Without a week of its own.
    LATER = "later"
    # Planned for a week that is over. Nobody puts a task here; it gets here by itself.
    LEFT_OVER = "left_over"


class PlanNeed(StrEnum):
    """Why a task of an automated project cannot go on without a person."""

    # Approved, but without a pull request.
    PULL_REQUEST = "pull_request"
    # A worker asked a question.
    ANSWER = "answer"


class DocumentKind(StrEnum):
    EXECUTION_PLAN = "execution_plan"
    DESIGN = "design"
    NOTES = "notes"


class ReleaseOutcome(StrEnum):
    """How a runner gives a claimed task back without handing it over."""

    # The run failed: the attempt counts, and too many failures block the task.
    FAILED = "failed"
    # The task cannot proceed as it stands; it stays blocked until moved to Planned again.
    BLOCKED = "blocked"
    # The runner stops without judging the task, e.g. on shutdown; no attempt is counted.
    RELEASED = "released"
    # The agent asks a question it cannot go on without; the note is the question. The task
    # is blocked until someone answers.
    NEEDS_INPUT = "needs_input"


class ClaimMode(StrEnum):
    """What a claim is for, and the mode a worker runs in."""

    # Take a planned task and do the work.
    IMPLEMENT = "implement"
    # Take a task in Review and decide whether its branch needs rework or is ready for a PR.
    REVIEW = "review"


class ReviewVerdict(StrEnum):
    """How a reviewer ends its review."""

    # The work is good; enough approvals for the head commit move the task to PR ready.
    APPROVE = "approve"
    # The work needs changes; the task goes back to Planned with the feedback.
    REWORK = "rework"
    # The reviewer cannot decide without a human; the card is blocked in Review with the
    # question.
    NEEDS_INPUT = "needs_input"
    # The review itself failed; the card stays in Review for other reviewers.
    FAILED = "failed"
    # The reviewer stops without judging, e.g. on shutdown; it may review the task again.
    RELEASED = "released"


class TaskEventKind(StrEnum):
    CLAIMED = "claimed"
    HANDED_OVER = "handed_over"
    FAILED = "failed"
    BLOCKED = "blocked"
    RELEASED = "released"
    EXPIRED = "expired"
    # A claim ended because someone moved the card or changed its holder.
    CLAIM_ENDED = "claim_ended"
    UNBLOCKED = "unblocked"
    # A run stopped from the board; the task went back to Planned.
    CANCELLED = "cancelled"
    # The needs-input loop: the agent's question, someone's answer, and a reviewer's feedback
    # when sending a task back from Review.
    QUESTION = "question"
    ANSWER = "answer"
    FEEDBACK = "feedback"
    # Review workers: a review claim taken, an approval, and a verdict sending the task back.
    # Each names the reviewer and the head commit it reviewed. An approval is also recorded
    # when someone moves the card from Review to PR ready.
    REVIEW_STARTED = "review_started"
    APPROVED = "approved"
    REWORK_REQUESTED = "rework_requested"
    # A review that ended without a verdict: expired, cancelled, released or failed.
    REVIEW_ENDED = "review_ended"
    # The task's pull request: opened from the board, or linked and unlinked by URL.
    PR_OPENED = "pr_opened"
    PR_LINKED = "pr_linked"
    PR_UNLINKED = "pr_unlinked"


BOARD_COLUMNS: tuple[BoardColumn, ...] = tuple(BoardColumn)
# The columns of a simple project: To do, Doing and Done.
SIMPLE_COLUMNS: tuple[BoardColumn, ...] = (
    BoardColumn.READY,
    BoardColumn.IN_PROGRESS,
    BoardColumn.DONE,
)


class WorkerStatus(StrEnum):
    """What a worker reports about itself."""

    IDLE = "idle"
    WORKING = "working"
    # Not taking work, such as after reaching a usage limit; the reason says why.
    PAUSED = "paused"


class WorkerState(StrEnum):
    """What the board shows: the reported status, or offline when the heartbeats stopped."""

    IDLE = "idle"
    WORKING = "working"
    PAUSED = "paused"
    OFFLINE = "offline"


class WorkerStep(StrEnum):
    PREPARING_WORKSPACE = "preparing_workspace"
    AGENT_RUNNING = "agent_running"
    VERIFYING = "verifying"
    HANDING_OVER = "handing_over"


class RunOutcome(StrEnum):
    """How an automated run ended."""

    # The work was handed over to Review.
    DONE = "done"
    FAILED = "failed"
    TIMED_OUT = "timed_out"
    # Stopped from the board, or by the worker shutting down.
    CANCELLED = "cancelled"
    # The agent's usage limit was reached; the task went back without counting an attempt.
    USAGE_LIMIT = "usage_limit"
    # The agent asked a question and the task waits for an answer.
    NEEDS_INPUT = "needs_input"


class InstructionType(StrEnum):
    """What a heartbeat reply asks a worker to do."""

    # Automation of the project is paused: take no new task until the instruction is gone.
    PAUSE = "pause"
    # Stop the run in progress, give its task back and sign off.
    STOP = "stop"
    # Stop the run of the named task; it is no longer claimed by the worker.
    CANCEL = "cancel"
