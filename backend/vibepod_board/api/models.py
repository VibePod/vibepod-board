"""Request bodies. They follow the zod schemas of the TS server: unknown keys are ignored,
titles are trimmed, and numbers and booleans must be real JSON numbers and booleans."""

import re
from datetime import date
from typing import Annotated, Any, Literal

from pydantic import (
    AfterValidator,
    AliasChoices,
    AwareDatetime,
    BeforeValidator,
    Field,
    StrictBool,
    StrictInt,
    StrictStr,
)

from vibepod_board.enums import (
    BoardColumn,
    ClaimMode,
    DocumentKind,
    IdeaStatus,
    Priority,
    ReleaseOutcome,
    ReviewVerdict,
    RunOutcome,
    TaskState,
    WorkerStatus,
    WorkerStep,
    Workflow,
)
from vibepod_board.schemas import ApiModel
from vibepod_board.services.claims import MAX_LEASE_SECONDS, MIN_LEASE_SECONDS
from vibepod_board.services.listing import BATCH_LIMIT
from vibepod_board.services.open_reviews import (
    MAX_REQUIRED_APPROVALS,
    MAX_REVIEW_ROUNDS,
    MIN_REQUIRED_APPROVALS,
    MIN_REVIEW_ROUNDS,
)
from vibepod_board.services.runs import COMMIT_LIMIT


def _required_trimmed(value: str) -> str:
    if not value.strip():
        raise ValueError("String must contain at least 1 character(s)")
    return value.strip()


def _project_key(value: str) -> str:
    value = value.strip()
    if not re.fullmatch(r"[A-Z]{1,3}", value):
        raise ValueError("Project ID must be 1 to 3 capital letters")
    return value


def _legacy_status(value: Any) -> Any:
    # An early client misspelled the status; accept it on the way in.
    return "denied" if value == "dennied" else value


RequiredText = Annotated[StrictStr, AfterValidator(_required_trimmed)]
ProjectKey = Annotated[StrictStr, AfterValidator(_project_key)]
Status = Annotated[IdeaStatus, BeforeValidator(_legacy_status)]
Ids = list[RequiredText]


class LoginRequest(ApiModel):
    username: StrictStr
    password: StrictStr


class PasswordChange(ApiModel):
    current_password: StrictStr
    # 12 to 128 characters, and not the current password.
    new_password: StrictStr


RequiredApprovals = Annotated[
    StrictInt, Field(ge=MIN_REQUIRED_APPROVALS, le=MAX_REQUIRED_APPROVALS)
]
MaxReviewRounds = Annotated[StrictInt, Field(ge=MIN_REVIEW_ROUNDS, le=MAX_REVIEW_ROUNDS)]


class ProjectSettings(ApiModel):
    # Approvals a task needs for its head commit to move to PR ready.
    required_approvals: RequiredApprovals | None = None
    # Rework verdicts in a row after which a task is blocked for a human.
    max_review_rounds: MaxReviewRounds | None = None


class ProjectCreate(ProjectSettings):
    key: ProjectKey
    title: RequiredText
    summary: StrictStr = ""
    workflow: Workflow = Workflow.AGENTS


class ProjectUpdate(ProjectSettings):
    key: ProjectKey | None = None
    title: RequiredText | None = None
    summary: StrictStr | None = None


# What a write may say about a date or a priority: a new value, or an empty string for none.
OptionalPriority = Priority | Literal[""] | None
OptionalTimestamp = AwareDatetime | Literal[""] | None


class WorkflowRequest(ApiModel):
    workflow: Workflow


class IdeaCreate(ApiModel):
    project_id: StrictStr | None = None
    title: RequiredText
    summary: StrictStr = ""
    details: StrictStr = ""
    labels: list[StrictStr] = Field(default_factory=list)
    acceptance_criteria: list[StrictStr] = Field(default_factory=list)
    depends_on: list[StrictStr] = Field(default_factory=list)
    repository_local_path: StrictStr | None = None
    repository_remote_url: StrictStr | None = None
    github_issue_url: StrictStr | None = None
    assignee: StrictStr | None = None
    priority: OptionalPriority = None
    # When the task should be done, and the real deadline after which it is too late.
    due_at: OptionalTimestamp = None
    closes_at: OptionalTimestamp = None


class ReadinessRequest(ApiModel):
    score: Annotated[StrictInt, Field(ge=1, le=10)]
    reason: RequiredText


class IdeaUpdate(ApiModel):
    title: RequiredText | None = None
    summary: StrictStr | None = None
    details: StrictStr | None = None
    labels: list[StrictStr] | None = None
    acceptance_criteria: list[StrictStr] | None = None
    depends_on: list[StrictStr] | None = None
    repository_local_path: StrictStr | None = None
    repository_remote_url: StrictStr | None = None
    github_issue_url: StrictStr | None = None
    # Free text naming whoever holds the task; an empty string releases it.
    assignee: StrictStr | None = None
    priority: OptionalPriority = None
    # When the task should be done, and the real deadline after which it is too late.
    due_at: OptionalTimestamp = None
    closes_at: OptionalTimestamp = None
    status: Status | None = None
    # True puts the task on the board, false removes its card.
    on_board: StrictBool | None = None
    # Records a readiness score in the same write.
    readiness: ReadinessRequest | None = None
    # Refuses the write (409) when the task changed since this updatedAt.
    expected_updated_at: RequiredText | None = None


class IdeaBatchItem(IdeaUpdate):
    id: RequiredText


class IdeaBatch(ApiModel):
    items: Annotated[list[IdeaBatchItem], Field(max_length=BATCH_LIMIT)]


class DependencyAdd(ApiModel):
    depends_on_id: RequiredText


class DependencySet(ApiModel):
    depends_on_ids: Ids


class ReadyRequest(ApiModel):
    available: StrictBool = True
    readiness: ReadinessRequest | None = None


class BoardCardUpdate(ApiModel):
    column: BoardColumn | None = None
    branch_name: StrictStr | None = None
    details: StrictStr | None = None
    repository_local_path: StrictStr | None = None
    repository_remote_url: StrictStr | None = None
    assignee: StrictStr | None = None
    # The suggested pull request; an empty string clears a field.
    suggested_pr_title: StrictStr | None = Field(
        default=None, validation_alias=AliasChoices("prTitle", "suggestedPrTitle")
    )
    suggested_pr_body: StrictStr | None = Field(
        default=None, validation_alias=AliasChoices("prBody", "suggestedPrBody")
    )
    # When a done card was done; moving a card to done sets it to now.
    completed_at: AwareDatetime | None = None
    expected_updated_at: RequiredText | None = None


class BoardCardBatchItem(BoardCardUpdate):
    id: RequiredText


class BoardCardBatch(ApiModel):
    items: Annotated[list[BoardCardBatchItem], Field(max_length=BATCH_LIMIT)]


class ArchiveDoneRequest(ApiModel):
    project_id: RequiredText


LeaseSeconds = Annotated[StrictInt, Field(ge=MIN_LEASE_SECONDS, le=MAX_LEASE_SECONDS)]


class ClaimRequest(ApiModel):
    project_id: RequiredText
    # Who claims: becomes the task's assignee, and must be named again to report back.
    assignee: RequiredText
    # Claim this task rather than the next one in the work order.
    task: RequiredText | None = None
    # Only tasks carrying every one of these labels (case-insensitive).
    labels: list[RequiredText] = Field(default_factory=list)
    # Only tasks whose latest readiness score is at least this.
    min_readiness: Annotated[StrictInt, Field(ge=1, le=10)] | None = None
    # Tasks to pass over, such as a run the runner just saw cancelled.
    exclude: Annotated[list[RequiredText], Field(max_length=BATCH_LIMIT)] = Field(
        default_factory=list
    )
    # How long the claim lasts unless renewed; the server default applies when omitted.
    lease_seconds: LeaseSeconds | None = None
    # implement takes a planned task; review takes a task in Review for a review.
    mode: ClaimMode = ClaimMode.IMPLEMENT


class RenewClaimRequest(ApiModel):
    assignee: RequiredText
    lease_seconds: LeaseSeconds | None = None


HeadSha = Annotated[StrictStr, Field(pattern=r"^\s*[0-9a-fA-F]{4,64}\s*$")]


class HandoverRequest(ApiModel):
    assignee: RequiredText
    branch_name: RequiredText | None = None
    # The commit the branch ends at; reviews and approvals are bound to it.
    head_sha: HeadSha | None = None
    note: StrictStr | None = None
    expected_updated_at: RequiredText | None = None
    # The pull request title and markdown description for the work; together they replace the
    # card's suggested pull request.
    pr_title: StrictStr | None = None
    pr_body: StrictStr | None = None


class ReleaseRequest(ApiModel):
    assignee: RequiredText
    outcome: ReleaseOutcome = ReleaseOutcome.FAILED
    # Why; required to block, since it is the reason shown on the card, and to ask for input,
    # since it is the question.
    note: StrictStr | None = None
    # Failed attempts before the task is blocked; the server default applies when omitted.
    max_attempts: Annotated[StrictInt, Field(ge=1, le=100)] | None = None


class DocumentCreate(ApiModel):
    project_id: StrictStr | None = None
    title: RequiredText
    kind: DocumentKind = DocumentKind.EXECUTION_PLAN
    content: StrictStr = ""
    linked_idea_ids: list[StrictStr] = Field(default_factory=list)
    linked_card_ids: list[StrictStr] = Field(default_factory=list)


class DocumentUpdate(ApiModel):
    title: RequiredText | None = None
    kind: DocumentKind | None = None
    content: StrictStr | None = None
    linked_idea_ids: list[StrictStr] | None = None
    linked_card_ids: list[StrictStr] | None = None


# Area to level, such as {"tasks": "read"}; GET /api/permission-areas lists both. An area
# that is not named gets no access.
Permissions = dict[StrictStr, StrictStr]
# A permission set for single projects, by project id.
ProjectPermissions = dict[StrictStr, Permissions]


class TokenCreate(ApiModel):
    name: RequiredText
    project_ids: Annotated[Ids, Field(min_length=1)]
    # One set for every project; full access when omitted.
    permissions: Permissions | None = None
    # A set of its own for single projects, which wins over `permissions` there.
    project_permissions: ProjectPermissions | None = None


class TokenUpdate(ApiModel):
    name: RequiredText | None = None
    # Replaces the token's projects. A project that stays keeps its permissions; one that
    # is added gets full access unless permissions are given for it.
    project_ids: Annotated[Ids, Field(min_length=1)] | None = None
    # Replaces the permission set of every project.
    permissions: Permissions | None = None
    # Replaces the permission set of single projects.
    project_permissions: ProjectPermissions | None = None


class UserCreate(ApiModel):
    # 3 to 64 characters from a-z, 0-9, dot, underscore and hyphen; lower-cased.
    username: StrictStr
    # The projects the user may work in. May be empty and filled in later.
    project_ids: Ids = Field(default_factory=list)


class UserUpdate(ApiModel):
    # Replaces the user's projects.
    project_ids: Ids | None = None
    # False signs the user out and blocks sign-in until it is true again.
    active: StrictBool | None = None


class OAuthApproval(ApiModel):
    project_ids: Annotated[Ids, Field(min_length=1)]
    # One set for every project; full access when omitted.
    permissions: Permissions | None = None
    # A set of its own for single projects, which wins over `permissions` there.
    project_permissions: ProjectPermissions | None = None


class WorkerRegistration(ApiModel):
    project_id: RequiredText
    # Shown on the board and used as the holder of the claims the worker takes.
    name: RequiredText
    agent: StrictStr = ""
    machine: StrictStr = ""
    # implement or review: what the worker claims tasks for.
    mode: ClaimMode = ClaimMode.IMPLEMENT
    # A short id of the running worker process, such as its container id.
    instance: StrictStr | None = None
    replace: StrictBool = False


class HeartbeatRequest(ApiModel):
    status: WorkerStatus
    # Why the worker is paused, such as a reached usage limit.
    status_reason: StrictStr | None = None
    # The task being worked on; required while working.
    task: RequiredText | None = None
    step: WorkerStep | None = None
    # The agent container or task running the task, as `vp task logs` takes it.
    run_id: StrictStr | None = None
    # The lease the worker's claims are renewed by; the server default when omitted.
    lease_seconds: LeaseSeconds | None = None


class PauseRequest(ApiModel):
    reason: StrictStr | None = None


class CancelRunRequest(ApiModel):
    reason: StrictStr | None = None
    # Refuses the cancel (409) when the card changed since this updatedAt.
    expected_updated_at: RequiredText | None = None


class RunCommitInput(ApiModel):
    sha: Annotated[StrictStr, Field(pattern=r"^[0-9a-fA-F]{4,64}$")]
    subject: StrictStr = ""


class RunReportRequest(ApiModel):
    kind: ClaimMode | None = None
    verdict: ReviewVerdict | None = None
    feedback: StrictStr | None = None
    outcome: RunOutcome
    # The agent's own summary of the run.
    summary: StrictStr = ""
    commits: Annotated[list[RunCommitInput], Field(max_length=COMMIT_LIMIT)] = Field(
        default_factory=list
    )
    branch_name: StrictStr | None = None
    verify_command: StrictStr | None = None
    verify_exit_code: StrictInt | None = None
    # Cut down to its head and tail when long.
    verify_output: StrictStr | None = None
    duration_seconds: Annotated[StrictInt, Field(ge=0)] | None = None
    failure_reason: StrictStr | None = None
    started_at: AwareDatetime | None = None
    finished_at: AwareDatetime | None = None
    worker_id: RequiredText | None = None
    worker_name: StrictStr | None = None
    agent: StrictStr | None = None


class AnswerRequest(ApiModel):
    answer: RequiredText
    # Refuses the answer (409) when the card changed since this updatedAt.
    expected_updated_at: RequiredText | None = None


class ReworkRequest(ApiModel):
    feedback: RequiredText
    # Refuses the feedback (409) when the card changed since this updatedAt.
    expected_updated_at: RequiredText | None = None


class ReviewRequest(ApiModel):
    # The reviewer holding the review.
    assignee: RequiredText
    verdict: ReviewVerdict
    # The commit reviewed, from the claim; a verdict for another commit is refused (409).
    head_sha: HeadSha | None = None
    # The feedback for rework, the question for needs_input, else an optional note.
    note: StrictStr | None = None


class RenewReviewRequest(ApiModel):
    assignee: RequiredText
    lease_seconds: LeaseSeconds | None = None


class CancelReviewRequest(ApiModel):
    reason: StrictStr | None = None


class ApproveRequest(ApiModel):
    note: StrictStr | None = None
    expected_updated_at: RequiredText | None = None


def _number_as_text(value: Any) -> Any:
    # "3 is done" easily becomes the number 3; a task is still named by text.
    return str(value) if isinstance(value, int) and not isinstance(value, bool) else value


PlannedTask = Annotated[
    StrictStr,
    BeforeValidator(_number_as_text),
    AfterValidator(_required_trimmed),
    Field(
        description="1, 2 or 3 for that BIG 3 task, any other bare number for a task of the "
        "personal project, else a key such as VP-236 or an id."
    ),
]
GivenSlot = Annotated[
    Literal["big3", "big5", "this_week", "next_week", "later", "none"],
    Field(
        description="When to do it: big3 (now, at most three), big5 (next, at most five), "
        "this_week, next_week, later, or none to take it out of the plan."
    ),
]
Big3Number = Annotated[
    StrictInt, Field(ge=1, le=3, description="Its number in big3; the lowest free one if omitted.")
]
Replaced = Annotated[
    PlannedTask,
    Field(description="When big3 or big5 is full: the task in it that goes back to this week."),
]
PlanMoment = Annotated[
    StrictStr,
    Field(description="ISO date or timestamp. Without an offset it is in the plan's time zone."),
]


class PlanItems[T: ApiModel](ApiModel):
    items: Annotated[list[T], Field(min_length=1, max_length=BATCH_LIMIT)]

    def changes(self) -> list[dict[str, Any]]:
        return [item.model_dump(exclude_unset=True, by_alias=False) for item in self.items]


class PlanMove(ApiModel):
    task: PlannedTask
    slot: GivenSlot
    position: Big3Number | None = None
    replace: Replaced | None = None


class PlanState(ApiModel):
    task: PlannedTask
    state: Annotated[TaskState, Field(description="todo, doing or done.")]
    completed_at: Annotated[
        PlanMoment | None, Field(description="When it was done, if not just now.")
    ] = None


class PlanAdd(ApiModel):
    title: RequiredText
    project: Annotated[
        RequiredText | None,
        Field(description="Project id, key or title; the personal project if omitted."),
    ] = None
    details: Annotated[
        StrictStr | None,
        Field(description="Markdown. Lines such as `- [ ] Write the intro` are its steps."),
    ] = None
    labels: Annotated[
        list[StrictStr] | None, Field(description="`quick` marks something small to do anytime.")
    ] = None
    priority: Priority | None = None
    due_at: Annotated[PlanMoment | None, Field(description="When to have it done.")] = None
    closes_at: Annotated[
        PlanMoment | None, Field(description="The real deadline, when that is later.")
    ] = None
    slot: Annotated[GivenSlot | None, Field(description="this_week if omitted.")] = None
    position: Big3Number | None = None
    replace: Replaced | None = None
    state: Annotated[
        TaskState, Field(description="done logs something that was finished already.")
    ] = TaskState.TODO
    completed_at: Annotated[
        PlanMoment | None, Field(description="When it was done, if not just now.")
    ] = None


class PlanMoves(PlanItems[PlanMove]):
    pass


class PlanStates(PlanItems[PlanState]):
    pass


class PlanAdds(PlanItems[PlanAdd]):
    pass


class PlanSettingsUpdate(ApiModel):
    # An IANA name such as Europe/Vienna.
    time_zone: StrictStr | None = None
    # 7, 14, 21 or 28.
    period_days: StrictInt | None = None
    # The last day of any one period.
    period_end: date | None = None
    # The personal project, by id, key or title.
    project: StrictStr | None = None
