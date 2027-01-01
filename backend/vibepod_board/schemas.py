"""API models. They serialize to the exact JSON the TypeScript server produced: camelCase
keys, optional fields left out rather than sent as null, and millisecond UTC timestamps."""

from datetime import UTC, date, datetime
from typing import Annotated, Any, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    PlainSerializer,
    SerializerFunctionWrapHandler,
    model_serializer,
)
from pydantic.alias_generators import to_camel

from vibepod_board.enums import (
    BoardColumn,
    ClaimMode,
    DocumentKind,
    IdeaStatus,
    InstructionType,
    PlanNeed,
    PlanSlot,
    Priority,
    ReviewVerdict,
    RunOutcome,
    TaskEventKind,
    TaskState,
    WorkerState,
    WorkerStep,
    Workflow,
)


def format_timestamp(value: datetime) -> str:
    """`2026-08-14T12:00:00.000Z`, the shape of JavaScript's `toISOString()`."""
    return value.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def now() -> datetime:
    """Truncated to milliseconds, so stored and echoed values round-trip exactly."""
    current = datetime.now(UTC)
    return current.replace(microsecond=current.microsecond // 1000 * 1000)


Timestamp = Annotated[datetime, PlainSerializer(format_timestamp, return_type=str)]


class ApiModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        serialize_by_alias=True,
        use_enum_values=True,
    )

    @model_serializer(mode="wrap")
    def _drop_unset_optionals(self, handler: SerializerFunctionWrapHandler) -> dict[str, Any]:
        return {key: value for key, value in handler(self).items() if value is not None}


class Project(ApiModel):
    id: str
    key: str
    title: str
    summary: str
    workflow: Workflow = Workflow.AGENTS
    # Approvals a task needs for its head commit to move to PR ready, and rework verdicts in
    # a row after which it is blocked for a human.
    required_approvals: int = 1
    max_review_rounds: int = 3
    # Set while the project is archived: hidden from the active views, read-only.
    archived_at: Timestamp | None = None
    created_at: Timestamp
    updated_at: Timestamp


class ProjectListItem(Project):
    """A project as the project list shows it, with how much it holds."""

    task_count: int = 0
    card_count: int = 0


class DeletedProject(ApiModel):
    id: str
    key: str
    title: str


class ProjectRef(ApiModel):
    id: str
    key: str
    title: str


class Idea(ApiModel):
    id: str
    project_id: str
    task_number: int
    title: str
    summary: str
    details: str
    status: IdeaStatus
    labels: list[str]
    acceptance_criteria: list[str]
    depends_on: list[str] = Field(default_factory=list)
    blocks: list[str] = Field(default_factory=list)
    blocked_by: list[str] = Field(default_factory=list)
    github_issue_url: str | None = None
    github_issue_number: int | None = None
    github_repository: str | None = None
    github_issue_state: str | None = None
    github_issue_updated_at: Timestamp | None = None
    github_synced_at: Timestamp | None = None
    repository_local_path: str | None = None
    repository_remote_url: str | None = None
    assignee: str | None = None
    priority: Priority | None = None
    # When its owner wants to have it done.
    due_at: Timestamp | None = None
    # The real deadline, after which it is too late.
    closes_at: Timestamp | None = None
    readiness_score: int | None = None
    readiness_reason: str | None = None
    readiness_evaluated_at: Timestamp | None = None
    created_at: Timestamp
    updated_at: Timestamp


class TaskReview(ApiModel):
    """A review claim and, once given, its verdict."""

    id: str
    idea_id: str
    task_key: str | None = None
    project_id: str
    reviewer: str
    worker_id: str | None = None
    # The commit under review; a verdict must name it.
    head_sha: str | None = None
    lease_expires_at: Timestamp
    open: bool
    # Left out while open, and when the review ended without one (expired or cancelled).
    verdict: ReviewVerdict | None = None
    feedback: str | None = None
    ended_reason: str | None = None
    ended_at: Timestamp | None = None
    created_at: Timestamp
    updated_at: Timestamp


class ReviewState(ApiModel):
    """Where a task stands with its reviewers: approvals for the current head commit against
    the project's requirement, open reviews, and every review, newest first."""

    task_id: str
    task_key: str | None = None
    column: BoardColumn | None = None
    head_sha: str | None = None
    required_approvals: int
    # Distinct reviewers that approved the current head commit.
    approvals: int
    approved_by: list[str]
    open_reviews: int
    review_rounds: int
    max_review_rounds: int
    items: list[TaskReview]


class BoardCard(ApiModel):
    review_state: ReviewState | None = None
    id: str
    project_id: str
    title: str
    details: str
    column: BoardColumn
    branch_name: str | None = None
    idea_id: str | None = None
    github_issue_url: str | None = None
    github_issue_number: int | None = None
    github_pr_url: str | None = None
    github_pr_number: int | None = None
    github_pr_repository: str | None = None
    github_pr_state: str | None = None
    github_pr_draft: bool | None = None
    github_pr_base: str | None = None
    github_pr_synced_at: Timestamp | None = None
    # The pull request title and markdown description the agent suggests at hand-over.
    suggested_pr_title: str | None = None
    suggested_pr_body: str | None = None
    suggested_pr_by: str | None = None
    suggested_pr_at: Timestamp | None = None
    repository_local_path: str | None = None
    repository_remote_url: str | None = None
    assignee: str | None = None
    labels: list[str]
    depends_on: list[str] = Field(default_factory=list)
    blocked_by: list[str] = Field(default_factory=list)
    readiness_score: int | None = None
    readiness_reason: str | None = None
    readiness_evaluated_at: Timestamp | None = None
    # Read from the task, like the dependencies above.
    priority: Priority | None = None
    due_at: Timestamp | None = None
    closes_at: Timestamp | None = None
    # When the card came to done; only done cards have it.
    completed_at: Timestamp | None = None
    archived_at: Timestamp | None = None
    # An automated claim, held by the assignee until it expires or is handed back.
    claimed_at: Timestamp | None = None
    claim_expires_at: Timestamp | None = None
    # Failed automated attempts since the card was last put in Planned by hand.
    attempts: int = 0
    # A blocked card stays in Planned and is skipped by claims.
    blocked_at: Timestamp | None = None
    blocked_reason: str | None = None
    # The agent's question while the task waits for an answer.
    question: str | None = None
    # The commit the last hand-over put up for review, and when; reviews are bound to it.
    head_sha: str | None = None
    handed_over_at: Timestamp | None = None
    # Rework verdicts in a row since the card was last moved by hand or approved.
    review_rounds: int = 0
    created_at: Timestamp
    updated_at: Timestamp


class KeyedIdea(Idea):
    """A task on its way out, carrying its human key. The key is never stored: the project
    bundle rejects unknown properties on a task."""

    key: str | None = None


class KeyedBoardCard(BoardCard):
    key: str | None = None


class EntityRef(ApiModel):
    id: str
    key: str | None = None
    updated_at: Timestamp


class CompactIdea(ApiModel):
    """Identity, state and relationships. Dependencies are named by key, and the free text
    is reduced to its size."""

    id: str
    key: str | None = None
    project_id: str
    task_number: int
    title: str
    status: IdeaStatus
    labels: list[str]
    column: BoardColumn | None = None
    assignee: str | None = None
    priority: Priority | None = None
    due_at: Timestamp | None = None
    closes_at: Timestamp | None = None
    readiness_score: int | None = None
    depends_on: list[str]
    blocked_by: list[str]
    details_length: int
    acceptance_criteria_count: int
    updated_at: Timestamp


class CompactBoardCard(ApiModel):
    id: str
    key: str | None = None
    idea_id: str | None = None
    project_id: str
    title: str
    column: BoardColumn
    branch_name: str | None = None
    labels: list[str]
    blocked_by: list[str]
    assignee: str | None = None
    claimed_at: Timestamp | None = None
    # Left out while zero.
    attempts: int | None = None
    blocked_reason: str | None = None
    question: str | None = None
    priority: Priority | None = None
    due_at: Timestamp | None = None
    completed_at: Timestamp | None = None
    readiness_score: int | None = None
    details_length: int
    updated_at: Timestamp


class CompactDocument(ApiModel):
    id: str
    project_id: str
    title: str
    kind: DocumentKind
    linked_idea_ids: list[str]
    content_length: int
    updated_at: Timestamp


class DeletedIdea(ApiModel):
    id: str
    task_id: str
    # Tasks that depended on the deleted one and lost that dependency.
    dependents: list[str]


class ReadinessEvent(ApiModel):
    id: str
    idea_id: str
    score: int
    reason: str
    created_at: Timestamp


class PlanDocument(ApiModel):
    id: str
    project_id: str
    title: str
    kind: DocumentKind
    content: str
    linked_idea_ids: list[str]
    linked_card_ids: list[str]
    created_at: Timestamp
    updated_at: Timestamp


class ActivityEvent(ApiModel):
    id: str
    type: str
    message: str
    created_at: Timestamp


class TaskEvent(ApiModel):
    id: str
    idea_id: str
    kind: TaskEventKind
    # Who did it: the claim holder for runner calls, else the admin or the token's name.
    actor: str | None = None
    message: str
    created_at: Timestamp


class Claim(ApiModel):
    task: KeyedIdea
    card: KeyedBoardCard


class ClaimResult(ApiModel):
    claimed: bool
    # The claimed task and its card; left out when nothing was claimed.
    item: Claim | None = None
    # A review claim: the review to report the verdict on, with the head commit to review.
    review: TaskReview | None = None
    # Why nothing was claimed.
    reason: str | None = None
    # True when nothing was claimed because automation of the project is paused.
    paused: bool | None = None


class TokenProject(ProjectRef):
    """A project a token is mapped to, with what the token may do in it."""

    # The level the token has in each area of this project: none, read or write.
    permissions: dict[str, str]


class ApiTokenSummary(ApiModel):
    id: str
    name: str
    # The username of the user the token belongs to; left out for the admin's tokens.
    owner: str | None = None
    projects: list[TokenProject]
    created_at: Timestamp
    last_used_at: Timestamp | None = None
    revoked_at: Timestamp | None = None


class BoardColumns(ApiModel):
    ready: list[BoardCard] = Field(default_factory=list)
    planned: list[BoardCard] = Field(default_factory=list)
    in_progress: list[BoardCard] = Field(default_factory=list)
    review: list[BoardCard] = Field(default_factory=list)
    pr_ready: list[BoardCard] = Field(default_factory=list)
    done: list[BoardCard] = Field(default_factory=list)

    # Column names are snake_case on the wire too, so they are exempt from the camelCase alias.
    model_config = ConfigDict(alias_generator=None)


class WorkOrderItem(ApiModel):
    id: str
    task_id: str
    project_id: str
    title: str
    status: IdeaStatus
    column: BoardColumn | None = None
    card_id: str | None = None
    position: int
    wave: int
    depends_on: list[str]
    blocked_by: list[str]
    is_blocked: bool
    is_complete: bool
    is_actionable: bool


class TaskWorkOrder(ApiModel):
    items: list[WorkOrderItem]
    cyclic_task_ids: list[str]


class BoardState(ApiModel):
    schema_version: Literal[3] = 3
    projects: list[Project]
    ideas: list[Idea]
    board_cards: list[BoardCard]
    readiness_events: list[ReadinessEvent]
    documents: list[PlanDocument]
    activity: list[ActivityEvent]


class CreatedApiToken(ApiModel):
    item: ApiTokenSummary
    token: str


class UserSummary(ApiModel):
    """A user as the admin sees them. The password is never part of it."""

    id: str
    username: str
    # False blocks sign-in and ends the user's sessions.
    active: bool
    # True while the password is the temporary one the board generated.
    must_change_password: bool
    project_ids: list[str]
    created_at: Timestamp
    last_login_at: Timestamp | None = None
    password_changed_at: Timestamp | None = None


class UserCredentials(ApiModel):
    """A user together with a temporary password, which is shown this once."""

    item: UserSummary
    temporary_password: str


class DeletedUser(ApiModel):
    id: str
    username: str


class PermissionArea(ApiModel):
    """One area a token's permissions cover, as the forms that edit them show it."""

    key: str
    label: str
    description: str
    # The levels the area offers, lowest first.
    levels: list[str]
    # The MCP tools each level unlocks; write includes the read tools.
    read_tools: list[str]
    write_tools: list[str]


class OAuthRequestInfo(ApiModel):
    """What the consent page shows about a sign-in that waits for approval."""

    id: str
    client_name: str
    redirect_uri: str
    expires_at: Timestamp


class ImportProjectResult(ApiModel):
    item: Project
    replaced: bool


class Worker(ApiModel):
    id: str
    project_id: str
    name: str
    agent: str
    machine: str
    mode: ClaimMode = ClaimMode.IMPLEMENT
    # A short id of the running worker process, such as its container id, when it sent one.
    instance: str | None = None
    # offline once the heartbeats stopped or the worker signed off.
    status: WorkerState
    status_reason: str | None = None
    # The task being worked on, with its key and title, the step it is in and since when.
    task_id: str | None = None
    task_key: str | None = None
    task_title: str | None = None
    step: WorkerStep | None = None
    task_started_at: Timestamp | None = None
    # The agent container or task running the current task, as `vp task logs` takes it.
    run_id: str | None = None
    started_at: Timestamp
    last_seen_at: Timestamp
    stopped_at: Timestamp | None = None
    # Asked from the board to stop; cleared once the worker signed off.
    stop_requested_at: Timestamp | None = None


class WorkerInstruction(ApiModel):
    """Something the board asks a worker to do, delivered with the heartbeat reply."""

    type: InstructionType
    reason: str | None = None
    task_id: str | None = None
    task_key: str | None = None


class WorkerSession(ApiModel):
    """The reply to a registration or heartbeat."""

    item: Worker
    instructions: list[WorkerInstruction] = Field(default_factory=list)
    # How often the board expects a heartbeat.
    heartbeat_seconds: int


class AutomationState(ApiModel):
    project_id: str
    paused: bool
    paused_at: Timestamp | None = None
    reason: str | None = None


class WorkerList(ApiModel):
    items: list[Worker]
    # The automation state when the list is for one project.
    automation: AutomationState | None = None


class RemovedWorkers(ApiModel):
    """The workers a removal took out, in their last state."""

    items: list[Worker]


class RunCommit(ApiModel):
    sha: str
    subject: str = ""


class TaskRun(ApiModel):
    """The report of one automated run of a task."""

    id: str
    idea_id: str
    worker_id: str | None = None
    worker_name: str | None = None
    agent: str | None = None
    kind: ClaimMode = ClaimMode.IMPLEMENT
    verdict: ReviewVerdict | None = None
    feedback: str | None = None
    outcome: RunOutcome
    summary: str
    commits: list[RunCommit]
    branch_name: str | None = None
    verify_command: str | None = None
    verify_exit_code: int | None = None
    verify_output: str | None = None
    # True when the verify output was cut down to fit the report.
    verify_output_truncated: bool = False
    duration_seconds: int | None = None
    failure_reason: str | None = None
    started_at: Timestamp | None = None
    finished_at: Timestamp | None = None
    created_at: Timestamp


class TaskStep(ApiModel):
    """A checkbox line of the task's details."""

    text: str
    done: bool


class PlanTask(ApiModel):
    """A task as a personal plan shows it, whatever its project looks like."""

    id: str
    key: str
    project_id: str
    title: str
    state: TaskState
    # Its column on the project's board; left out while it has no card.
    column: BoardColumn | None = None
    labels: list[str]
    priority: Priority | None = None
    due_at: Timestamp | None = None
    closes_at: Timestamp | None = None
    completed_at: Timestamp | None = None
    assignee: str | None = None
    # Left out for a task that is not in the plan.
    slot: PlanSlot | None = None
    # Its number in BIG 3.
    position: int | None = None
    # When it came to its slot. Without a slot: when it began to need somebody, else when
    # it was created.
    since: date
    # Only in BIG 3.
    steps: list[TaskStep] | None = None
    need: PlanNeed | None = None
    # What the worker asked.
    question: str | None = None


class PlanSpan(ApiModel):
    """Whole days, the last one included."""

    start: date
    end: date


class PlanSettings(ApiModel):
    # Left out until it is set; days then begin and end in UTC.
    time_zone: str | None = None
    period_days: int
    # The last day of one period, from which every other period and week follows.
    period_end: date
    # The personal project.
    project: ProjectRef | None = None


class PersonalPlan(ApiModel):
    """Somebody's plan across their projects. A task has one place in it, but can show in
    `doing`, `needs_you`, `coming_up` and `quick` besides."""

    settings: PlanSettings
    today: date
    period: PlanSpan
    week: PlanSpan
    following_week: PlanSpan
    done_today: int
    done_in_period: int
    # Open tasks, and those finished today, which keep their number until it is given away.
    big3: list[PlanTask]
    free_big3: list[int]
    # Numbers held by tasks in projects the caller may not read.
    hidden_big3: list[int]
    big5: list[PlanTask]
    this_week: list[PlanTask]
    next_week: list[PlanTask]
    # Planned for a week that is over, oldest first.
    left_over: list[PlanTask]
    later: list[PlanTask]
    # In progress and not in BIG 3.
    doing: list[PlanTask]
    needs_you: list[PlanTask]
    # Due in the next seven days, or late.
    coming_up: list[PlanTask]
    # Open tasks with the label `quick`.
    quick: list[PlanTask]


class PlanDay(ApiModel):
    date: date
    items: list[PlanTask]


class PlanPeriod(ApiModel):
    """What was finished in one period, and what the plan holds from weeks that are over."""

    period: PlanSpan
    # 0 is the current period, -1 the one before it.
    offset: int
    done: int
    # Days on which something was finished, the latest first.
    days: list[PlanDay]
    # Only for the current period.
    left_over: list[PlanTask] | None = None
    # Whether anything was finished before this period.
    has_earlier: bool


class PlanTaskPage(ApiModel):
    """One task with its text and the notes linked to it."""

    task: PlanTask
    idea: Idea
    notes: list[PlanDocument]


class PlanChange(ApiModel):
    """What a write to the plan changed, in the order it was given, and the plan after it."""

    items: list[PlanTask]
    plan: PersonalPlan
