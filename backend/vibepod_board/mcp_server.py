"""FastMCP server at /mcp.

Clients authenticate with the same project-scoped `vbp_…` tokens as the REST API, pasted
into their configuration or obtained by OAuth sign-in. `BoardOAuthProvider` resolves a
token to its projects and their permissions; `PermissionMiddleware` hides and refuses the
tools outside those permissions, and every tool then runs with the projects that allow
it. Tool names and arguments match the TypeScript server, so existing agent configurations
keep working.
"""

import json
from collections.abc import Callable, Sequence
from contextvars import ContextVar
from typing import Annotated, Any, Literal

import httpx
import mcp_types as mt
from fastmcp import FastMCP
from fastmcp.exceptions import ResourceError, ToolError
from fastmcp.resources.base import Resource, ResourceResult
from fastmcp.server.dependencies import get_access_token
from fastmcp.server.middleware import CallNext, Middleware, MiddlewareContext
from fastmcp.tools.base import Tool, ToolResult
from pydantic import AwareDatetime, BaseModel, Field
from sqlmodel import Session

from vibepod_board import permissions
from vibepod_board.access import (
    AccessContext,
    TokenAccess,
    for_operation,
    require_admin,
    token_access,
)
from vibepod_board.api.deps import worker_timing
from vibepod_board.api.github import github_client
from vibepod_board.api.models import BoardCardBatchItem, IdeaBatchItem, RunCommitInput
from vibepod_board.config import Settings
from vibepod_board.db import get_engine
from vibepod_board.enums import (
    BoardColumn,
    ClaimMode,
    DocumentKind,
    IdeaStatus,
    ReleaseOutcome,
    ReviewVerdict,
    RunOutcome,
    WorkerStatus,
    WorkerStep,
    Workflow,
)
from vibepod_board.errors import BoardError
from vibepod_board.github import GitHubClient
from vibepod_board.mcp_plan import add_plan_tools
from vibepod_board.oauth import BoardOAuthProvider
from vibepod_board.services import (
    automation,
    board,
    claims,
    conversation,
    dependencies,
    documents,
    github_sync,
    history,
    ideas,
    project_archive,
    project_workflow,
    projects,
    pull_requests,
    readiness,
    reviews,
    runs,
    state,
    workers,
)
from vibepod_board.services.claims import MAX_LEASE_SECONDS, MIN_LEASE_SECONDS
from vibepod_board.services.listing import BATCH_LIMIT
from vibepod_board.services.open_reviews import (
    MAX_REQUIRED_APPROVALS,
    MAX_REVIEW_ROUNDS,
    MIN_REQUIRED_APPROVALS,
    MIN_REVIEW_ROUNDS,
)
from vibepod_board.services.runs import COMMIT_LIMIT
from vibepod_board.services.views import View, project_cards, project_documents, project_ideas

TaskId = Annotated[
    str,
    Field(
        min_length=1,
        description="Task id, key such as VP-236, or bare task number when the token covers "
        "one project.",
    ),
]
CardId = Annotated[
    str,
    Field(min_length=1, description="Card id, or the key of its task such as VP-236."),
]
ProjectFilter = Annotated[
    str | None, Field(description="Limit to one project, by id, key or title.")
]
Score = Annotated[int, Field(ge=1, le=10)]
ViewArg = Annotated[
    View | None,
    Field(
        description="ref (id, key, updatedAt), compact (omits free text, names dependencies "
        "by key) or full (the whole record)."
    ),
]
UpdatedSince = Annotated[
    str | None,
    Field(description="ISO timestamp with a UTC offset; returns only records changed after it."),
]
AssigneeFilter = Annotated[
    list[Annotated[str, Field(min_length=1)]] | None,
    Field(description="Holders to match exactly, such as Claude::Subagent101."),
]
Unassigned = Annotated[
    bool | None,
    Field(
        description="True also returns work nobody holds; with assignee the two widen each other."
    ),
]
Assignee = Annotated[
    str | None,
    Field(
        description="Free text naming who holds the task, such as "
        "Claude::Subagent101::Worktree12. An empty string releases it."
    ),
]
ExpectedUpdatedAt = Annotated[
    str | None,
    Field(
        min_length=1,
        description="Refuse the write if the record changed since this updatedAt.",
    ),
]
PriorityArg = Annotated[
    Literal["A", "B", "C", ""] | None,
    Field(description="A, B or C, A being the most important. An empty string clears it."),
]
DueAt = Annotated[
    str | None,
    Field(
        description="When the task should be done: an ISO timestamp with a UTC offset. An "
        "empty string clears it."
    ),
]
ClosesAt = Annotated[
    str | None,
    Field(
        description="The real deadline, after which it is too late, when that differs from "
        "dueAt: an ISO timestamp with a UTC offset. An empty string clears it."
    ),
]
Holder = Annotated[
    str,
    Field(
        min_length=1,
        description="Who holds the claim, such as Claude::Runner::laptop. It becomes the "
        "task's assignee and must be named again to renew, hand over or release.",
    ),
]
LeaseSeconds = Annotated[
    int | None,
    Field(
        ge=MIN_LEASE_SECONDS,
        le=MAX_LEASE_SECONDS,
        description="How long the claim lasts unless renewed; the server default when omitted.",
    ),
]
HeadSha = Annotated[
    str | None,
    Field(pattern=r"^\s*[0-9a-fA-F]{4,64}\s*$", description="A commit SHA."),
]
Mode = Annotated[
    ClaimMode,
    Field(
        description="implement (default) takes planned tasks to work on; review takes tasks "
        "in Review to judge."
    ),
]
MCP_LIST_LIMIT = 200
READ_ONLY = {"readOnlyHint": True}
IDEMPOTENT = {"idempotentHint": True}


class ReadinessInput(BaseModel):
    score: Score
    reason: Annotated[str, Field(min_length=1)]


def token_from_request() -> TokenAccess:
    """The calling token with every project it is mapped to, before any narrowing."""
    access_token = get_access_token()
    if access_token is None:
        raise ToolError("Authentication required")
    claims = access_token.claims
    # A token whose claims carry no permissions has none: only what needs no permission.
    return token_access(
        access_token.client_id, claims.get("project_ids", []), claims.get("permissions", {})
    )


# The caller's access to the tool or resource being served. `PermissionMiddleware` sets it
# for the length of the call; the tool, which runs in a worker thread, reads it from there.
_operation_access: ContextVar[TokenAccess | None] = ContextVar("operation_access", default=None)


def current_access() -> TokenAccess:
    """The caller, narrowed to the projects whose permissions cover the tool or resource
    being served. Nothing is served that the middleware did not check first."""
    access = _operation_access.get()
    if access is None:
        raise ToolError("This token cannot use this operation")
    return access


def _may_use(access: TokenAccess | None, needs: Any) -> bool:
    """Whether a listing shows the tool or resource that needs `needs`: when at least one
    of the token's projects allows it. `access` is `None` outside an MCP request, where the
    reference at /api/mcp-tools reads the whole catalog from the server without a token;
    over /mcp a request never gets here without one."""
    if access is None:
        return True
    try:
        for_operation(access, needs)
    except BoardError:
        return False
    return True


def _listing_access() -> TokenAccess | None:
    return None if get_access_token() is None else token_from_request()


class PermissionMiddleware(Middleware):
    """Applies the token's permissions before a tool or resource is reached: the call runs
    with the projects whose permissions cover it, and is refused when none does. Listings
    leave out what no project allows, so an agent only sees the tools it can call."""

    async def on_list_tools(
        self,
        context: MiddlewareContext[mt.ListToolsRequest],
        call_next: CallNext[mt.ListToolsRequest, Sequence[Tool]],
    ) -> Sequence[Tool]:
        tools = await call_next(context)
        access = _listing_access()
        return [
            tool for tool in tools if _may_use(access, permissions.TOOL_PERMISSIONS.get(tool.name))
        ]

    async def on_call_tool(
        self,
        context: MiddlewareContext[mt.CallToolRequestParams],
        call_next: CallNext[mt.CallToolRequestParams, ToolResult],
    ) -> ToolResult:
        needs = permissions.TOOL_PERMISSIONS.get(context.message.name)
        try:
            access = for_operation(token_from_request(), needs)
        except BoardError as error:
            raise ToolError(error.message) from error
        marker = _operation_access.set(access)
        try:
            return await call_next(context)
        finally:
            _operation_access.reset(marker)

    async def on_list_resources(
        self,
        context: MiddlewareContext[mt.ListResourcesRequest],
        call_next: CallNext[mt.ListResourcesRequest, Sequence[Resource]],
    ) -> Sequence[Resource]:
        resources = await call_next(context)
        access = _listing_access()
        return [
            resource
            for resource in resources
            if _may_use(access, permissions.RESOURCE_PERMISSIONS.get(str(resource.uri)))
        ]

    async def on_read_resource(
        self,
        context: MiddlewareContext[mt.ReadResourceRequestParams],
        call_next: CallNext[mt.ReadResourceRequestParams, ResourceResult],
    ) -> ResourceResult:
        needs = permissions.RESOURCE_PERMISSIONS.get(str(context.message.uri))
        try:
            access = for_operation(token_from_request(), needs)
        except BoardError as error:
            raise ResourceError(error.message) from error
        marker = _operation_access.set(access)
        try:
            return await call_next(context)
        finally:
            _operation_access.reset(marker)


def _json(value: Any) -> Any:
    if isinstance(value, BaseModel):
        return value.model_dump(mode="json")
    if isinstance(value, list):
        return [_json(item) for item in value]
    if isinstance(value, dict):
        return {key: _json(item) for key, item in value.items()}
    return value


def run(operation: Callable[[Session, AccessContext], Any]) -> dict[str, Any]:
    """Runs a service call with the caller's access in its own session.

    Tools are sync and FastMCP runs them in a worker thread, so blocking database access
    does not stall the event loop.
    """
    access = current_access()
    try:
        with Session(get_engine(), expire_on_commit=False) as session:
            return _json(operation(session, access))
    except BoardError as error:
        raise ToolError(error.message) from error


def create_mcp_server(
    settings: Settings, github_transport: httpx.BaseTransport | None = None
) -> FastMCP:
    mcp = FastMCP(
        "vibepod-board",
        version="0.1.0",
        auth=BoardOAuthProvider(settings.public_url, settings.oauth_redirect_uris),
        middleware=[PermissionMiddleware()],
    )

    def github() -> GitHubClient:
        try:
            return github_client(settings, github_transport)
        except BoardError as error:
            raise ToolError(error.message) from error

    @mcp.resource(
        "vibepod-board://state",
        name="board-state",
        title="VibePod Board State",
        description="Full scoped vibepod-board state as JSON.",
        mime_type="application/json",
    )
    def board_state() -> str:
        return json.dumps(run(state.board_state), indent=2)

    @mcp.tool(
        title="List Projects",
        description="List projects that contain tasks, board cards, and notes, with their "
        "task and card counts. Active projects only by default; archived true lists only "
        "archived projects, includeArchived true lists both.",
        annotations=READ_ONLY,
    )
    def list_projects(
        archived: bool = False,
        includeArchived: bool = False,  # noqa: N803
    ) -> dict[str, Any]:
        selected = None if includeArchived else archived
        return run(lambda s, a: {"items": projects.list_projects(s, a, selected)})

    @mcp.tool(
        title="Archive Project",
        description="Archive a project: it leaves the project list and default listings, "
        "writes to it are refused and its automation is paused; reads still work. Refused "
        "while workers of the project are connected or its tasks are claimed or under review. "
        "Undo with restore_project.",
    )
    def archive_project(
        projectId: Annotated[  # noqa: N803
            str, Field(min_length=1, description="Project id, key or title.")
        ],
    ) -> dict[str, Any]:
        return run(
            lambda s, a: {
                "item": project_archive.archive_project(s, a, projectId, worker_timing(settings))
            }
        )

    @mcp.tool(
        title="Restore Project",
        description="Restore an archived project to the active project list. Its automation "
        "stays paused until resume_automation.",
    )
    def restore_project(
        projectId: Annotated[  # noqa: N803
            str, Field(min_length=1, description="Project id, key or title.")
        ],
    ) -> dict[str, Any]:
        return run(lambda s, a: {"item": project_archive.restore_project(s, a, projectId)})

    @mcp.tool(
        title="Delete Project",
        description="Permanently delete an archived project with all its tasks, board cards, "
        "notes, workers and token links. This is irreversible: export the project first if "
        "it may be needed again. Active projects are refused; archive them first. confirmKey "
        "must repeat the project key.",
        annotations={"destructiveHint": True},
    )
    def delete_project(
        projectId: Annotated[  # noqa: N803
            str, Field(min_length=1, description="Project id, key or title.")
        ],
        confirmKey: Annotated[  # noqa: N803
            str, Field(min_length=1, description="The project key, to confirm the deletion.")
        ],
    ) -> dict[str, Any]:
        return run(
            lambda s, a: {"item": project_archive.delete_project(s, a, projectId, confirmKey)}
        )

    @mcp.tool(
        title="Create Project",
        description="Create a project container for tasks, board cards, and notes. workflow "
        "simple gives it a board with To do (ready), Doing (in_progress) and Done, for work "
        "people do themselves.",
    )
    def create_project(
        key: Annotated[str, Field(pattern=r"^[A-Z]{1,3}$")],
        title: Annotated[str, Field(min_length=1)],
        summary: str | None = None,
        workflow: Workflow = Workflow.AGENTS,
    ) -> dict[str, Any]:
        def operation(session: Session, access: AccessContext) -> dict[str, Any]:
            require_admin(access)
            return {
                "item": projects.create_project(session, key, title, summary, workflow=workflow)
            }

        return run(operation)

    def echo_idea(session: Session, idea: Any, view: View | None) -> dict[str, Any]:
        """Writes echo a compact record: the caller already knows what it sent."""
        return {"item": project_ideas(session, [idea], view or View.COMPACT)[0]}

    def echo_card(session: Session, card: Any, view: View | None) -> dict[str, Any]:
        return {"item": project_cards(session, [card], view or View.COMPACT)[0]}

    @mcp.tool(
        title="List Ideas",
        description="List tasks with refinement and readiness state. Accepts a project id, key "
        "or title, and filters by status, assignee or modification time. Returns compact "
        "records unless view says otherwise; pass nextCursor back as cursor to continue.",
        annotations=READ_ONLY,
    )
    def list_ideas(
        projectId: ProjectFilter = None,  # noqa: N803
        status: list[IdeaStatus] | None = None,
        updatedSince: UpdatedSince = None,  # noqa: N803
        assignee: AssigneeFilter = None,
        unassigned: Unassigned = None,
        view: ViewArg = None,
        limit: Annotated[
            int | None,
            Field(ge=1, le=500, description="Defaults to 200; pass nextCursor to continue."),
        ] = None,
        cursor: Annotated[str | None, Field(min_length=1)] = None,
    ) -> dict[str, Any]:
        def operation(session: Session, access: AccessContext) -> dict[str, Any]:
            chosen = view or View.COMPACT
            filters = ideas.IdeaFilter(
                project=projectId,
                status=status or [],
                updated_since=updatedSince,
                assignee=assignee or [],
                unassigned=bool(unassigned),
                # MCP lists are capped by default; REST stays unlimited.
                limit=limit or MCP_LIST_LIMIT,
                cursor=cursor,
            )
            page = ideas.list_ideas_page(session, access, filters)
            cards = (
                board.list_cards(session, access, filters=board.CardFilter(project=projectId))
                if chosen == View.COMPACT
                else None
            )
            result: dict[str, Any] = {"items": project_ideas(session, page.items, chosen, cards)}
            if page.next_cursor:
                result["nextCursor"] = page.next_cursor
            return result

        return run(operation)

    @mcp.tool(
        title="Get Task",
        description="Read one task by reference: its id, its key such as VP-236, or a bare "
        "task number when the token covers one project. Returns the full record by default.",
        annotations=READ_ONLY,
    )
    def get_idea(idea: TaskId, view: ViewArg = None) -> dict[str, Any]:
        return run(
            lambda s, a: {
                "item": project_ideas(s, [ideas.get_idea(s, a, idea)], view or View.FULL)[0]
            }
        )

    @mcp.tool(
        title="Get Board Card",
        description="Read one board card by reference: its id, or the key of the task it "
        "belongs to such as VP-236. Returns the full record by default.",
        annotations=READ_ONLY,
    )
    def get_board_card(card: CardId, view: ViewArg = None) -> dict[str, Any]:
        return run(
            lambda s, a: {
                "item": project_cards(s, [board.get_card(s, a, card)], view or View.FULL)[0]
            }
        )

    @mcp.tool(
        title="Create Idea",
        description="Create a task for refinement. The project accepts an id, key or title; "
        "omitting it uses the token's project. Echoes a compact record unless view says "
        "otherwise.",
    )
    def create_idea(
        title: Annotated[str, Field(min_length=1)],
        projectId: str | None = None,  # noqa: N803
        summary: str | None = None,
        details: str | None = None,
        labels: list[str] | None = None,
        acceptanceCriteria: list[str] | None = None,  # noqa: N803
        dependsOn: Annotated[  # noqa: N803
            list[str] | None,
            Field(description="Tasks in the same project that must be done first, by id or key."),
        ] = None,
        repositoryLocalPath: str | None = None,  # noqa: N803
        repositoryRemoteUrl: str | None = None,  # noqa: N803
        assignee: Assignee = None,
        priority: PriorityArg = None,
        dueAt: DueAt = None,  # noqa: N803
        closesAt: ClosesAt = None,  # noqa: N803
        view: ViewArg = None,
    ) -> dict[str, Any]:
        return run(
            lambda s, a: echo_idea(
                s,
                ideas.create_idea(
                    s,
                    a,
                    title=title,
                    project_id=projectId,
                    summary=summary,
                    details=details,
                    labels=labels,
                    acceptance_criteria=acceptanceCriteria,
                    depends_on=dependsOn,
                    repository_local_path=repositoryLocalPath,
                    repository_remote_url=repositoryRemoteUrl,
                    assignee=assignee,
                    priority=priority,
                    due_at=dueAt,
                    closes_at=closesAt,
                ),
                view,
            )
        )

    @mcp.tool(
        title="Update Idea",
        description="Edit one task. Accepts an id, a key such as VP-236, or a bare task number "
        "when the token covers one project. Only provided fields change. Setting status to "
        "ready puts the task on the board; onBoard false removes its card. Pass readiness to "
        "record a score in the same write, and expectedUpdatedAt to refuse the write if the "
        "task changed since you read it. To claim a task safely, write assignee with the "
        "expectedUpdatedAt you read, so a competing claim is refused rather than overwritten. "
        "Echoes a compact record unless view says otherwise.",
        annotations=IDEMPOTENT,
    )
    def update_idea(
        id: TaskId,
        title: Annotated[str | None, Field(min_length=1)] = None,
        summary: str | None = None,
        details: str | None = None,
        labels: list[str] | None = None,
        acceptanceCriteria: list[str] | None = None,  # noqa: N803
        dependsOn: Annotated[  # noqa: N803
            list[str] | None,
            Field(description="Replaces the full set of blocking tasks (ids or keys) when given."),
        ] = None,
        repositoryLocalPath: str | None = None,  # noqa: N803
        repositoryRemoteUrl: str | None = None,  # noqa: N803
        githubIssueUrl: Annotated[  # noqa: N803
            str | None,
            Field(
                description="Link the task to a GitHub issue "
                "(https://github.com/owner/repo/issues/123); an empty string unlinks it."
            ),
        ] = None,
        assignee: Assignee = None,
        priority: PriorityArg = None,
        dueAt: DueAt = None,  # noqa: N803
        closesAt: ClosesAt = None,  # noqa: N803
        status: IdeaStatus | None = None,
        onBoard: Annotated[  # noqa: N803
            bool | None,
            Field(description="True puts the task on the Kanban board, false removes its card."),
        ] = None,
        readiness: Annotated[
            ReadinessInput | None, Field(description="Records a readiness score in the same write.")
        ] = None,
        expectedUpdatedAt: ExpectedUpdatedAt = None,  # noqa: N803
        view: ViewArg = None,
    ) -> dict[str, Any]:
        return run(
            lambda s, a: echo_idea(
                s,
                ideas.update_idea(
                    s,
                    a,
                    id,
                    title=title,
                    summary=summary,
                    details=details,
                    labels=labels,
                    acceptance_criteria=acceptanceCriteria,
                    depends_on=dependsOn,
                    status=status,
                    repository_local_path=repositoryLocalPath,
                    repository_remote_url=repositoryRemoteUrl,
                    github_issue_url=githubIssueUrl,
                    assignee=assignee,
                    priority=priority,
                    due_at=dueAt,
                    closes_at=closesAt,
                    on_board=onBoard,
                    readiness=readiness,
                    expected_updated_at=expectedUpdatedAt,
                ),
                view,
            )
        )

    @mcp.tool(
        title="Update Tasks",
        description=f"Apply up to {BATCH_LIMIT} task writes in one transaction. Each item is an "
        "update_idea input, including its own optional expectedUpdatedAt. All-or-nothing: one "
        "failing item rolls the whole batch back and names its position. Returns bare "
        "references unless view says otherwise.",
    )
    def update_ideas(
        items: Annotated[list[IdeaBatchItem], Field(max_length=BATCH_LIMIT)],
        view: ViewArg = None,
    ) -> dict[str, Any]:
        changes = [item.model_dump(exclude_unset=True, by_alias=False) for item in items]
        return run(
            lambda s, a: {
                "items": project_ideas(s, ideas.update_ideas(s, a, changes), view or View.REF)
            }
        )

    @mcp.tool(
        title="Update Board Cards",
        description=f"Apply up to {BATCH_LIMIT} card writes in one transaction, moving and "
        "editing in the same call. All-or-nothing, same as update_ideas.",
    )
    def update_board_cards(
        items: Annotated[list[BoardCardBatchItem], Field(max_length=BATCH_LIMIT)],
        view: ViewArg = None,
    ) -> dict[str, Any]:
        changes = [item.model_dump(exclude_unset=True, by_alias=False) for item in items]
        return run(
            lambda s, a: {
                "items": project_cards(s, board.update_cards(s, a, changes), view or View.REF)
            }
        )

    @mcp.tool(
        title="Delete Task",
        description="Permanently delete a task with its board card, dependency edges and "
        "readiness history; documents stop linking to it. This cannot be undone — to reject "
        "work but keep the record, set status to denied with update_idea instead. A linked "
        "GitHub issue is not touched. Returns the ids of tasks that depended on it.",
    )
    def delete_idea(id: TaskId) -> dict[str, Any]:
        return run(lambda s, a: ideas.delete_idea(s, a, id))

    @mcp.tool(
        title="Push Task to GitHub",
        description="Create the task's GitHub issue, or update its title, body and labels "
        "when the task is already linked. Fails when the issue changed on GitHub since the "
        "last sync; pull first in that case. Never opens or closes the issue.",
    )
    def push_github_issue(id: TaskId) -> dict[str, Any]:
        client = github()
        return run(
            lambda s, a: {"item": github_sync.push(s, a, id, client, settings.github_repository)}
        )

    @mcp.tool(
        title="Pull Task from GitHub",
        description="Refresh a linked task from its GitHub issue: title, labels, state and "
        "sync time. Details are only filled when empty; status and board column never "
        "change.",
    )
    def pull_github_issue(id: TaskId) -> dict[str, Any]:
        client = github()
        return run(lambda s, a: {"item": github_sync.pull(s, a, id, client)})

    @mcp.tool(
        title="Open Pull Request",
        description="Open the GitHub pull request for a card in PR ready, with the card's "
        "branch as head. The branch must already be on GitHub; the board never pushes. "
        "Title, base and body default to the card's suggested pull request (from "
        "hand_over_task or update_board_card) and the branch of a dependency's open PR (else "
        "the default branch). Without a suggestion the title is the task title and the body "
        "the task summary. The default body closes the linked issue (Closes #n) when it is in "
        "the same repository and the suggestion does not close it yet. When a PR for the branch is "
        "already open, that one is linked instead.",
    )
    def open_pull_request(
        id: CardId,
        title: str | None = None,
        base: Annotated[str | None, Field(description="Branch to merge into.")] = None,
        body: str | None = None,
        draft: bool = False,
    ) -> dict[str, Any]:
        client = github()
        return run(
            lambda s, a: {
                "item": pull_requests.open_pull_request(
                    s, a, id, client, title=title, base=base, body=body, draft=draft
                )
            }
        )

    @mcp.tool(
        title="Link Pull Request",
        description="Link a pull request opened by hand to a card by its URL "
        "(https://github.com/owner/repo/pull/123); an empty string unlinks it. With "
        "GITHUB_TOKEN set, the PR's state is read from GitHub.",
    )
    def link_pull_request(id: CardId, url: str) -> dict[str, Any]:
        client = github() if settings.github_token and url.strip() else None
        return run(lambda s, a: {"item": pull_requests.link_pull_request(s, a, id, url, client)})

    @mcp.tool(
        title="Upsert GitHub Issue",
        description="Import a GitHub issue you fetched yourself: creates a task for it, or "
        "refreshes the task already linked to the same repository and number in the "
        "project. Skipped (unchanged: true) when remoteUpdatedAt is not newer than the "
        "last sync. Details of an existing task are never overwritten.",
    )
    def upsert_github_issue(
        repository: Annotated[str, Field(pattern=r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")],
        number: Annotated[int, Field(gt=0)],
        url: Annotated[
            str,
            Field(
                min_length=1,
                description="The issue's html_url; must name the same repository and number.",
            ),
        ],
        title: Annotated[str, Field(min_length=1)],
        state: Literal["open", "closed"],
        remoteUpdatedAt: Annotated[  # noqa: N803
            AwareDatetime, Field(description="The issue's updated_at, with a UTC offset.")
        ],
        body: str | None = None,
        labels: list[str] | None = None,
        projectId: str | None = None,  # noqa: N803
    ) -> dict[str, Any]:
        return run(
            lambda s, a: github_sync.upsert_issue(
                s,
                a,
                repository=repository,
                number=number,
                url=url,
                title=title,
                state=state,
                remote_updated_at=remoteUpdatedAt,
                body=body or "",
                labels=labels or [],
                project_id=projectId,
            )
        )

    @mcp.tool(
        title="Add Task Dependency",
        description="Make a task depend on another task in the same project. The dependency "
        "must be finished (board column done) or denied before the task is unblocked. "
        "Cycles are rejected. Both tasks accept an id or a key such as VP-236.",
    )
    def add_idea_dependency(
        id: Annotated[str, Field(min_length=1, description="Task that is blocked.")],
        dependsOnId: Annotated[  # noqa: N803
            str, Field(min_length=1, description="Task that must finish first.")
        ],
        view: ViewArg = None,
    ) -> dict[str, Any]:
        return run(
            lambda s, a: echo_idea(s, dependencies.add_dependency(s, a, id, dependsOnId), view)
        )

    @mcp.tool(
        title="Remove Task Dependency",
        description="Drop one dependency edge between two tasks.",
    )
    def remove_idea_dependency(
        id: TaskId,
        dependsOnId: TaskId,  # noqa: N803
        view: ViewArg = None,
    ) -> dict[str, Any]:
        return run(
            lambda s, a: echo_idea(s, dependencies.remove_dependency(s, a, id, dependsOnId), view)
        )

    @mcp.tool(
        title="Set Task Dependencies",
        description="Replace the full set of tasks a task depends on. Pass an empty list to "
        "clear all dependencies.",
    )
    def set_idea_dependencies(
        id: TaskId,
        dependsOnIds: list[str],  # noqa: N803
        view: ViewArg = None,
    ) -> dict[str, Any]:
        return run(
            lambda s, a: echo_idea(s, dependencies.set_dependencies(s, a, id, dependsOnIds), view)
        )

    @mcp.tool(
        title="List Work Order",
        description="List tasks in dependency-resolved execution order. Each item reports "
        "position, wave (0 = no dependencies), blockedBy, isBlocked, isComplete, and "
        "isActionable. Work items with isActionable true can be started now; anything in "
        "cyclicTaskIds could not be ordered.",
        annotations=READ_ONLY,
    )
    def list_work_order(projectId: ProjectFilter = None) -> dict[str, Any]:  # noqa: N803
        return run(lambda s, a: ideas.work_order(s, a, projectId))

    @mcp.tool(
        title="Mark Idea Ready",
        description="Mark a task ready and put it on the Kanban board. Accepts an id or a key "
        "such as VP-236, and an optional readiness score recorded in the same write.",
    )
    def mark_idea_ready(
        id: TaskId, readiness: ReadinessInput | None = None, view: ViewArg = None
    ) -> dict[str, Any]:
        return run(lambda s, a: echo_idea(s, ideas.mark_ready(s, a, id, readiness), view))

    @mcp.tool(
        title="List Board",
        description="Read the Kanban board columns. Accepts a project id, key or title, and "
        "filters by column, assignee or modification time. Archived cards are left out; see "
        "list_archived_cards. Returns compact cards unless view says otherwise.",
        annotations=READ_ONLY,
    )
    def list_board(
        projectId: ProjectFilter = None,  # noqa: N803
        column: list[BoardColumn] | None = None,
        updatedSince: UpdatedSince = None,  # noqa: N803
        assignee: AssigneeFilter = None,
        unassigned: Unassigned = None,
        view: ViewArg = None,
    ) -> dict[str, Any]:
        def operation(session: Session, access: AccessContext) -> dict[str, Any]:
            filters = board.CardFilter(
                project=projectId,
                column=column or [],
                updated_since=updatedSince,
                assignee=assignee or [],
                unassigned=bool(unassigned),
            )
            columns = board.board_columns(session, access, filters=filters)
            return {
                "columns": {
                    name: project_cards(session, cards, view or View.COMPACT)
                    for name, cards in dict(columns).items()
                }
            }

        return run(operation)

    @mcp.tool(
        title="Move Board Card",
        description="Deprecated: use update_board_card, which moves and edits in one call. "
        "Move a board card to another Kanban column.",
        annotations=IDEMPOTENT,
    )
    def move_board_card(id: CardId, column: BoardColumn, view: ViewArg = None) -> dict[str, Any]:
        return run(lambda s, a: echo_card(s, board.move_card(s, a, id, column), view))

    @mcp.tool(
        title="Archive Board Card",
        description="Archive a card from the done column: it leaves the board (list_board) "
        "but keeps its task, dependencies, readiness history and GitHub link, and still "
        "counts as done. Cards in other columns are rejected.",
    )
    def archive_board_card(id: TaskId) -> dict[str, Any]:
        return run(lambda s, a: {"item": board.archive_card(s, a, id)})

    @mcp.tool(
        title="Unarchive Board Card",
        description="Put an archived card back on the board in the done column.",
    )
    def unarchive_board_card(id: TaskId) -> dict[str, Any]:
        return run(lambda s, a: {"item": board.unarchive_card(s, a, id)})

    @mcp.tool(
        title="List Archived Cards",
        description="List archived board cards, most recently archived first.",
    )
    def list_archived_cards(projectId: ProjectFilter = None) -> dict[str, Any]:  # noqa: N803
        return run(lambda s, a: {"items": board.list_archived_cards(s, a, projectId)})

    @mcp.tool(
        title="Update Board Card",
        description="Edit one board card, moving and editing in the same call. Accepts a card "
        "id or the key of its task such as VP-236. Only provided fields change. A claim "
        "written here also lands on the task. prTitle and prBody (markdown) edit the "
        "pull request the card suggests for Open PR; an empty string clears one. "
        "suggestedPrTitle and suggestedPrBody are also accepted. Moving a card to done "
        "records the moment in completedAt; give completedAt for work that was done earlier. "
        "Pass "
        "expectedUpdatedAt to refuse a stale write. Echoes a compact record unless view says "
        "otherwise.",
        annotations=IDEMPOTENT,
    )
    def update_board_card(
        id: CardId,
        column: BoardColumn | None = None,
        branchName: str | None = None,  # noqa: N803
        details: str | None = None,
        repositoryLocalPath: str | None = None,  # noqa: N803
        repositoryRemoteUrl: str | None = None,  # noqa: N803
        assignee: Assignee = None,
        suggestedPrTitle: str | None = None,  # noqa: N803
        suggestedPrBody: str | None = None,  # noqa: N803
        prTitle: str | None = None,  # noqa: N803
        prBody: str | None = None,  # noqa: N803
        completedAt: Annotated[  # noqa: N803
            str | None,
            Field(description="When a done card was done: an ISO timestamp with a UTC offset."),
        ] = None,
        expectedUpdatedAt: ExpectedUpdatedAt = None,  # noqa: N803
        view: ViewArg = None,
    ) -> dict[str, Any]:
        changes: dict[str, Any] = {
            "column": column,
            "details": details,
            "assignee": assignee,
            "suggested_pr_title": prTitle if prTitle is not None else suggestedPrTitle,
            "suggested_pr_body": prBody if prBody is not None else suggestedPrBody,
            "completed_at": completedAt,
            "expected_updated_at": expectedUpdatedAt,
            **{
                key: value
                for key, value in {
                    "branch_name": branchName,
                    "repository_local_path": repositoryLocalPath,
                    "repository_remote_url": repositoryRemoteUrl,
                }.items()
                if value is not None
            },
        }
        return run(lambda s, a: echo_card(s, board.update_card(s, a, id, **changes), view))

    @mcp.tool(
        title="Claim Next Task",
        description="Claim the next planned task of a project for an automated run, in the "
        "board's work order: its card moves to In progress and assignee becomes its holder. "
        "Tasks with unfinished dependencies, blocked tasks and tasks someone already holds are "
        "skipped. Narrow by labels (all must match) or a minimum readiness score, or name one "
        "task. The claim expires unless renewed with renew_task_claim; report back with "
        "hand_over_task or release_task. Returns claimed false with a reason when nothing can "
        "be claimed, and the full task and card when something was. With mode review it takes "
        "the next task in Review for a review instead: the card stays in Review, and the "
        "result's review names the headSha to judge. Tasks without a branch, blocked tasks, "
        "tasks you already reviewed at their head commit and tasks with enough approvals and "
        "open reviews are skipped. Report the verdict with submit_review.",
    )
    def claim_next_task(
        projectId: Annotated[  # noqa: N803
            str, Field(min_length=1, description="Project id, key or title.")
        ],
        assignee: Holder,
        task: Annotated[
            str | None,
            Field(min_length=1, description="Claim this task (id or key) instead of the next."),
        ] = None,
        labels: Annotated[
            list[Annotated[str, Field(min_length=1)]] | None,
            Field(description="Only tasks carrying every one of these labels."),
        ] = None,
        minReadiness: Annotated[  # noqa: N803
            int | None,
            Field(ge=1, le=10, description="Only tasks whose readiness score is at least this."),
        ] = None,
        exclude: Annotated[
            list[Annotated[str, Field(min_length=1)]] | None,
            Field(
                max_length=BATCH_LIMIT,
                description="Tasks (ids or keys) to pass over, such as one whose run was "
                "just cancelled.",
            ),
        ] = None,
        leaseSeconds: LeaseSeconds = None,  # noqa: N803
        mode: Mode = ClaimMode.IMPLEMENT,
    ) -> dict[str, Any]:
        return run(
            lambda s, a: claims.claim_task(
                s,
                a,
                projectId,
                assignee,
                task=task,
                labels=labels,
                min_readiness=minReadiness,
                exclude=exclude,
                lease_seconds=leaseSeconds,
                default_lease_seconds=settings.claim_lease_seconds,
                max_attempts=settings.claim_max_attempts,
                mode=mode,
            )
        )

    @mcp.tool(
        title="Renew Task Claim",
        description="Extend a claim you hold so it does not expire while you work. Does not "
        "change updatedAt.",
        annotations=IDEMPOTENT,
    )
    def renew_task_claim(
        id: CardId,
        assignee: Holder,
        leaseSeconds: LeaseSeconds = None,  # noqa: N803
        view: ViewArg = None,
    ) -> dict[str, Any]:
        return run(
            lambda s, a: echo_card(
                s,
                claims.renew_claim(s, a, id, assignee, leaseSeconds, settings.claim_lease_seconds),
                view,
            )
        )

    @mcp.tool(
        title="Hand Over Task",
        description="Move a task you claimed to Review with the branch that holds the work, "
        "ending the claim. A note is recorded in the task history. headSha is the commit the "
        "branch ends at: reviews and approvals are bound to it. "
        "Pass prTitle and prBody to "
        "suggest the pull request for the work; Open PR starts from them. Describe the change, "
        "not the task: what changed and why, notable decisions, how it was tested, in a few "
        "short markdown lines, without repeating the spec or a log of the run. A later "
        "hand-over with either field replaces the suggestion; without them it is kept.",
    )
    def hand_over_task(
        id: CardId,
        assignee: Holder,
        branchName: Annotated[  # noqa: N803
            str | None, Field(min_length=1, description="Branch with the work.")
        ] = None,
        note: str | None = None,
        expectedUpdatedAt: ExpectedUpdatedAt = None,  # noqa: N803
        headSha: HeadSha = None,  # noqa: N803
        prTitle: Annotated[  # noqa: N803
            str | None,
            Field(description="Suggested pull request title: short, imperative, about the change."),
        ] = None,
        prBody: Annotated[  # noqa: N803
            str | None,
            Field(
                description="Suggested pull request description in markdown: what changed and "
                "why, notable decisions, how it was tested. Closes #n is added when opening."
            ),
        ] = None,
        view: ViewArg = None,
    ) -> dict[str, Any]:
        return run(
            lambda s, a: echo_card(
                s,
                claims.hand_over_task(
                    s,
                    a,
                    id,
                    assignee,
                    branch_name=branchName,
                    note=note,
                    expected_updated_at=expectedUpdatedAt,
                    head_sha=headSha,
                    pr_title=prTitle,
                    pr_body=prBody,
                ),
                view,
            )
        )

    @mcp.tool(
        title="Release Task",
        description="Give a task you claimed back to Planned, with a note. outcome failed "
        "(default) counts a failed attempt, and the attempt that reaches maxAttempts blocks "
        "the task instead; blocked blocks it outright with the note as the reason shown on "
        "the card; needs_input blocks it with the note as a question that waits for an "
        "answer; released counts nothing. A blocked task is skipped by claims until someone "
        "moves it to Planned again or answers its question.",
    )
    def release_task(
        id: CardId,
        assignee: Holder,
        outcome: ReleaseOutcome = ReleaseOutcome.FAILED,
        note: str | None = None,
        maxAttempts: Annotated[  # noqa: N803
            int | None,
            Field(ge=1, le=100, description="Failed attempts before the task is blocked."),
        ] = None,
        view: ViewArg = None,
    ) -> dict[str, Any]:
        return run(
            lambda s, a: echo_card(
                s,
                claims.release_task(
                    s,
                    a,
                    id,
                    assignee,
                    outcome=outcome,
                    note=note,
                    max_attempts=maxAttempts,
                    default_max_attempts=settings.claim_max_attempts,
                ),
                view,
            )
        )

    @mcp.tool(
        title="List Task History",
        description="What happened to a task under automation, newest first: claims, "
        "hand-overs, failed attempts, blocks, expired claims, and the questions, answers and "
        "review feedback of the needs-input and rework loop.",
        annotations=READ_ONLY,
    )
    def list_task_history(id: TaskId) -> dict[str, Any]:
        return run(lambda s, a: {"items": history.list_task_history(s, a, id)})

    @mcp.tool(
        title="List Workers",
        description="List the automated workers connected to your projects (or one project), "
        "seen in the last day: name, agent, machine, instance (a short id of the worker "
        "process, such as its container id; tells restarts under one name apart), status "
        "(idle, working, paused or offline), the task being worked on with its step, since when "
        "and its runId (the agent container or task, as `vp task logs` takes it), and when each "
        "was started and last seen.",
        annotations=READ_ONLY,
    )
    def list_workers(projectId: ProjectFilter = None) -> dict[str, Any]:  # noqa: N803
        def operation(session: Session, access: AccessContext) -> dict[str, Any]:
            timing = worker_timing(settings)
            result: dict[str, Any] = {
                "items": workers.list_workers(session, access, projectId, timing)
            }
            if projectId:
                result["automation"] = automation.get_automation(session, access, projectId)
            return result

        return run(operation)

    @mcp.tool(
        title="Register Worker",
        description="Connect an automated worker to a project; it shows up on the board right "
        "away. Its name is the holder of the claims it takes (use it as the assignee of "
        "claim_next_task). A connected name is refused unless replace is true; an offline "
        "registration is replaced and removed, keeping its claims. `instance` is a short id "
        "of the worker process, such as its container id. Send worker_heartbeat every "
        "heartbeatSeconds, and sign_off_worker when done. A worker in review mode claims "
        "with mode review.",
    )
    def register_worker(
        projectId: Annotated[  # noqa: N803
            str, Field(min_length=1, description="Project id, key or title.")
        ],
        name: Annotated[str, Field(min_length=1)],
        agent: str | None = None,
        machine: str | None = None,
        mode: Mode = ClaimMode.IMPLEMENT,
        instance: str | None = None,
        replace: bool = False,
    ) -> dict[str, Any]:
        return run(
            lambda s, a: workers.register_worker(
                s,
                a,
                projectId,
                name,
                agent,
                machine,
                instance,
                worker_timing(settings),
                mode,
                replace=replace,
            )
        )

    @mcp.tool(
        title="Worker Heartbeat",
        description="Report that a worker is alive: its status (idle, working or paused, with "
        "a reason when paused), the task it works on and the step it is in (preparing_workspace, "
        "agent_running, verifying, handing_over), and the runId of the agent container or task "
        "running it. Renews the claims the worker holds. The reply carries instructions for "
        "the worker. A worker that was removed gets NotFound.",
    )
    def worker_heartbeat(
        id: Annotated[str, Field(min_length=1, description="Worker id from register_worker.")],
        status: WorkerStatus,
        statusReason: str | None = None,  # noqa: N803
        task: Annotated[
            str | None, Field(min_length=1, description="The task being worked on.")
        ] = None,
        step: WorkerStep | None = None,
        leaseSeconds: LeaseSeconds = None,  # noqa: N803
        runId: str | None = None,  # noqa: N803
    ) -> dict[str, Any]:
        return run(
            lambda s, a: workers.heartbeat(
                s,
                a,
                id,
                status,
                status_reason=statusReason,
                task=task,
                step=step,
                lease_seconds=leaseSeconds,
                run_id=runId,
                timing=worker_timing(settings),
            )
        )

    @mcp.tool(
        title="Sign Off Worker",
        description="Disconnect a worker: it is removed from the board, and claims it still "
        "holds go back to Planned without counting an attempt. The reply is its last state.",
    )
    def sign_off_worker(
        id: Annotated[str, Field(min_length=1, description="Worker id from register_worker.")],
    ) -> dict[str, Any]:
        return run(
            lambda s, a: {
                "item": workers.sign_off(
                    s, a, id, settings.claim_max_attempts, worker_timing(settings)
                )
            }
        )

    @mcp.tool(
        title="Pause Automation",
        description="Pause automation of a project: claims are refused and every worker of the "
        "project is told to pause with its next heartbeat reply. Runs in progress finish; "
        "use cancel_task_run to stop one.",
    )
    def pause_automation(
        projectId: Annotated[  # noqa: N803
            str, Field(min_length=1, description="Project id, key or title.")
        ],
        reason: str | None = None,
    ) -> dict[str, Any]:
        return run(lambda s, a: automation.pause_automation(s, a, projectId, reason))

    @mcp.tool(
        title="Resume Automation",
        description="Resume automation of a paused project: claims are accepted again and "
        "workers stop being told to pause.",
    )
    def resume_automation(
        projectId: Annotated[  # noqa: N803
            str, Field(min_length=1, description="Project id, key or title.")
        ],
    ) -> dict[str, Any]:
        return run(lambda s, a: automation.resume_automation(s, a, projectId))

    @mcp.tool(
        title="Stop Worker",
        description="Stop a worker: its next heartbeat reply tells it to give its task back and "
        "sign off, which removes it. A worker that is already offline has its claims released "
        "and is removed at once.",
    )
    def stop_worker(
        id: Annotated[str, Field(min_length=1, description="Worker id from list_workers.")],
    ) -> dict[str, Any]:
        return run(
            lambda s, a: {
                "item": workers.stop_worker(
                    s, a, id, settings.claim_max_attempts, worker_timing(settings)
                )
            }
        )

    @mcp.tool(
        title="Remove Worker",
        description="Remove an offline worker (its heartbeats stopped) from the board. Claims "
        "it still holds go back to Planned without counting an attempt; its run reports and "
        "task history keep its name. A connected worker is refused: stop it first.",
    )
    def remove_worker(
        id: Annotated[str, Field(min_length=1, description="Worker id from list_workers.")],
    ) -> dict[str, Any]:
        return run(
            lambda s, a: {
                "item": workers.remove_worker(
                    s, a, id, settings.claim_max_attempts, worker_timing(settings)
                )
            }
        )

    @mcp.tool(
        title="Remove Offline Workers",
        description="Remove every offline worker of your projects (or one project), as "
        "remove_worker does; connected workers stay. Returns the removed workers.",
    )
    def remove_offline_workers(projectId: ProjectFilter = None) -> dict[str, Any]:  # noqa: N803
        return run(
            lambda s, a: {
                "items": workers.remove_offline_workers(
                    s, a, projectId, settings.claim_max_attempts, worker_timing(settings)
                )
            }
        )

    @mcp.tool(
        title="Cancel Task Run",
        description="Stop the automated run of a claimed task: it returns to Planned without "
        "counting a failed attempt, and the worker is told to cancel with its next heartbeat "
        "reply. On a task in Review it cancels the open reviews instead; the task stays in "
        "Review.",
    )
    def cancel_task_run(
        id: CardId,
        reason: str | None = None,
        expectedUpdatedAt: ExpectedUpdatedAt = None,  # noqa: N803
        view: ViewArg = None,
    ) -> dict[str, Any]:
        return run(
            lambda s, a: echo_card(s, claims.cancel_run(s, a, id, reason, expectedUpdatedAt), view)
        )

    @mcp.tool(
        title="Add Run Report",
        description="Add the report of an automated run to its task: outcome (done, failed, "
        "timed_out, cancelled, usage_limit, needs_input), the agent's summary, the commits "
        "made, the verify "
        "command with its exit code and output, the duration and the failure reason. Long "
        "verify output is cut down to its head and tail. Reports accumulate as the task's "
        "history of attempts.",
    )
    def add_run_report(
        id: TaskId,
        outcome: RunOutcome,
        summary: str | None = None,
        commits: Annotated[list[RunCommitInput] | None, Field(max_length=COMMIT_LIMIT)] = None,
        branchName: str | None = None,  # noqa: N803
        verifyCommand: str | None = None,  # noqa: N803
        verifyExitCode: int | None = None,  # noqa: N803
        verifyOutput: str | None = None,  # noqa: N803
        durationSeconds: Annotated[int | None, Field(ge=0)] = None,  # noqa: N803
        failureReason: str | None = None,  # noqa: N803
        startedAt: AwareDatetime | None = None,  # noqa: N803
        finishedAt: AwareDatetime | None = None,  # noqa: N803
        workerId: str | None = None,  # noqa: N803
        workerName: str | None = None,  # noqa: N803
        agent: str | None = None,
        kind: ClaimMode | None = None,
        verdict: ReviewVerdict | None = None,
        feedback: str | None = None,
    ) -> dict[str, Any]:
        return run(
            lambda s, a: {
                "item": runs.add_run_report(
                    s,
                    a,
                    id,
                    outcome,
                    summary=summary,
                    commits=commits or [],
                    branch_name=branchName,
                    verify_command=verifyCommand,
                    verify_exit_code=verifyExitCode,
                    verify_output=verifyOutput,
                    duration_seconds=durationSeconds,
                    failure_reason=failureReason,
                    started_at=startedAt,
                    finished_at=finishedAt,
                    worker_id=workerId,
                    worker_name=workerName,
                    agent=agent,
                    kind=kind,
                    verdict=verdict,
                    feedback=feedback,
                )
            }
        )

    @mcp.tool(
        title="List Run Reports",
        description="The automated runs of a task, newest first: the history of its attempts. "
        "Returns 20 by default; pass nextCursor back as before for older runs.",
        annotations=READ_ONLY,
    )
    def list_run_reports(
        id: TaskId,
        limit: Annotated[int | None, Field(ge=1, le=runs.RUNS_PAGE_MAX)] = None,
        before: Annotated[str | None, Field(description="nextCursor of the previous page.")] = None,
    ) -> dict[str, Any]:
        def page(s: Session, a: AccessContext) -> dict[str, Any]:
            listed = runs.list_run_reports(s, a, id, limit=limit, before=before)
            return {"items": listed.items, "nextCursor": listed.next_cursor}

        return run(page)

    @mcp.tool(
        title="Submit Review",
        description="End a review you hold (from claim_next_task with mode review) with its "
        "verdict, naming the headSha you reviewed. approve records an approval, and the task "
        "moves to PR ready once it has the project's requiredApprovals for its head commit. "
        "rework (note is the feedback) sends it back to Planned and ends the other open "
        "reviews; after maxReviewRounds rework verdicts in a row it is blocked for a human "
        "instead. needs_input (note is the question) blocks it in Review until someone "
        "answers; failed and released end the review without judging. A verdict for an older "
        "head commit is refused. Returns the task's approval state.",
    )
    def submit_review(
        id: CardId,
        assignee: Holder,
        verdict: ReviewVerdict,
        headSha: HeadSha = None,  # noqa: N803
        note: str | None = None,
    ) -> dict[str, Any]:
        return run(lambda s, a: reviews.submit_review(s, a, id, assignee, verdict, headSha, note))

    @mcp.tool(
        title="Renew Task Review",
        description="Extend a review you hold so it does not expire; worker heartbeats do the "
        "same.",
        annotations=IDEMPOTENT,
    )
    def renew_task_review(
        id: CardId,
        assignee: Holder,
        leaseSeconds: LeaseSeconds = None,  # noqa: N803
    ) -> dict[str, Any]:
        return run(
            lambda s, a: {
                "item": reviews.renew_review(
                    s, a, id, assignee, leaseSeconds, settings.claim_lease_seconds
                )
            }
        )

    @mcp.tool(
        title="List Task Reviews",
        description="The reviews of a task, newest first, with their reviewer, head commit, "
        "verdict and feedback, and its approval state: approvals from distinct reviewers for "
        "the current head commit against requiredApprovals, open reviews and review rounds.",
        annotations=READ_ONLY,
    )
    def list_task_reviews(id: TaskId) -> dict[str, Any]:
        return run(lambda s, a: reviews.review_state(s, a, id))

    @mcp.tool(
        title="Cancel Task Review",
        description="Cancel one open review of a task: it ends without a verdict, the task "
        "stays in Review, and the reviewer's worker is told to cancel.",
    )
    def cancel_task_review(
        id: CardId,
        reviewId: Annotated[str, Field(min_length=1)],  # noqa: N803
        reason: str | None = None,
    ) -> dict[str, Any]:
        return run(lambda s, a: reviews.cancel_review(s, a, id, reviewId, reason))

    @mcp.tool(
        title="Update Project Settings",
        description="Change the review settings of a project: requiredApprovals, the approvals "
        "a task needs for its head commit to move to PR ready, and maxReviewRounds, the "
        "rework verdicts in a row after which it is blocked for a human. workflow switches "
        "between agents and simple, a board with To do (ready), Doing (in_progress) and Done; "
        "going simple moves the cards of the other columns and puts every open task on the "
        "board, and is refused while workers are connected.",
    )
    def update_project_settings(
        projectId: Annotated[  # noqa: N803
            str, Field(min_length=1, description="Project id, key or title.")
        ],
        requiredApprovals: Annotated[  # noqa: N803
            int | None, Field(ge=MIN_REQUIRED_APPROVALS, le=MAX_REQUIRED_APPROVALS)
        ] = None,
        maxReviewRounds: Annotated[  # noqa: N803
            int | None, Field(ge=MIN_REVIEW_ROUNDS, le=MAX_REVIEW_ROUNDS)
        ] = None,
        workflow: Workflow | None = None,
    ) -> dict[str, Any]:
        def operation(session: Session, access: AccessContext) -> dict[str, Any]:
            if workflow is not None:
                project_workflow.set_workflow(
                    session, access, projectId, workflow, worker_timing(settings)
                )
            return {
                "item": projects.update_project_settings(
                    session, access, projectId, requiredApprovals, maxReviewRounds
                )
            }

        return run(operation)

    @mcp.tool(
        title="Answer Task Question",
        description="Answer the question a task waits on after its automated run asked for "
        "input; the task goes back to Planned and the next run gets the answer. A question "
        "from a reviewer is answered in Review, where the reviewers pick the task up again. "
        "Pass the "
        "expectedUpdatedAt you read to refuse an answer to a question that has since changed.",
    )
    def answer_task_question(
        id: CardId,
        answer: Annotated[str, Field(min_length=1)],
        expectedUpdatedAt: ExpectedUpdatedAt = None,  # noqa: N803
        view: ViewArg = None,
    ) -> dict[str, Any]:
        return run(
            lambda s, a: echo_card(
                s, conversation.answer_question(s, a, id, answer, expectedUpdatedAt), view
            )
        )

    @mcp.tool(
        title="Request Task Rework",
        description="Send a task from Review or PR ready back to Planned with feedback. "
        "It keeps its branch, and the next automated run continues there "
        "with the feedback in its prompt. "
        "Pass the expectedUpdatedAt you read to refuse feedback on an older review cycle.",
    )
    def request_task_rework(
        id: CardId,
        feedback: Annotated[str, Field(min_length=1)],
        expectedUpdatedAt: ExpectedUpdatedAt = None,  # noqa: N803
        view: ViewArg = None,
    ) -> dict[str, Any]:
        return run(
            lambda s, a: echo_card(
                s, conversation.request_rework(s, a, id, feedback, expectedUpdatedAt), view
            )
        )

    @mcp.tool(
        title="Set Card Readiness",
        description="Record an LLM-evaluated readiness score (1-10) with a short reason on a "
        "board card. Does not change updated_at, so a later content edit marks the score "
        "stale.",
        annotations=IDEMPOTENT,
    )
    def set_card_readiness(
        id: CardId,
        score: Score,
        reason: Annotated[str, Field(min_length=1)],
        view: ViewArg = None,
    ) -> dict[str, Any]:
        return run(
            lambda s, a: echo_card(s, readiness.set_card_readiness(s, a, id, score, reason), view)
        )

    @mcp.tool(
        title="Set Idea Readiness",
        description="Record an LLM-evaluated readiness score (1-10) with a short reason on an "
        "idea; mirrors onto its linked board card. Does not change updated_at, so a later "
        "content edit marks the score stale.",
        annotations=IDEMPOTENT,
    )
    def set_idea_readiness(
        id: TaskId,
        score: Score,
        reason: Annotated[str, Field(min_length=1)],
        view: ViewArg = None,
    ) -> dict[str, Any]:
        return run(
            lambda s, a: echo_idea(s, readiness.set_idea_readiness(s, a, id, score, reason), view)
        )

    @mcp.tool(
        title="List Idea Readiness History",
        description="List an idea's readiness rating history, newest first (score, reason, date).",
        annotations=READ_ONLY,
    )
    def list_idea_readiness(id: TaskId) -> dict[str, Any]:
        return run(lambda s, a: {"items": readiness.list_idea_readiness(s, a, id)})

    @mcp.tool(
        title="List Readiness",
        description="Latest readiness score per task for a whole project, or for named tasks. "
        "Accepts project keys and task keys such as VP-236. Set latestOnly to false for the "
        "full history.",
        annotations=READ_ONLY,
    )
    def list_readiness(
        project: ProjectFilter = None,
        tasks: list[Annotated[str, Field(min_length=1)]] | None = None,
        latestOnly: bool | None = None,  # noqa: N803
    ) -> dict[str, Any]:
        return run(
            lambda s, a: {
                "items": readiness.list_readiness(s, a, project, tasks, latestOnly is not False)
            }
        )

    @mcp.tool(
        title="Create Document",
        description="Create an execution plan, design doc, or notes document.",
    )
    def create_document(
        title: Annotated[str, Field(min_length=1)],
        projectId: str | None = None,  # noqa: N803
        kind: DocumentKind | None = None,
        content: str | None = None,
        linkedIdeaIds: list[str] | None = None,  # noqa: N803
        linkedCardIds: list[str] | None = None,  # noqa: N803
    ) -> dict[str, Any]:
        return run(
            lambda s, a: {
                "item": documents.create_document(
                    s,
                    a,
                    title=title,
                    project_id=projectId,
                    kind=kind,
                    content=content,
                    linked_idea_ids=linkedIdeaIds,
                    linked_card_ids=linkedCardIds,
                )
            }
        )

    @mcp.tool(
        title="Update Document",
        description="Edit an existing document's fields. Only provided fields change; "
        "omitted fields are left as-is.",
    )
    def update_document(
        id: TaskId,
        title: Annotated[str | None, Field(min_length=1)] = None,
        kind: DocumentKind | None = None,
        content: str | None = None,
        linkedIdeaIds: list[str] | None = None,  # noqa: N803
        linkedCardIds: list[str] | None = None,  # noqa: N803
    ) -> dict[str, Any]:
        return run(
            lambda s, a: {
                "item": documents.update_document(
                    s,
                    a,
                    id,
                    title=title,
                    kind=kind,
                    content=content,
                    linked_idea_ids=linkedIdeaIds,
                    linked_card_ids=linkedCardIds,
                )
            }
        )

    @mcp.tool(
        title="List Documents",
        description="List execution plans and other planning documents. Accepts a project id, "
        "key or title, and filters by kind or by modification time. Returns compact records "
        "unless view says otherwise.",
        annotations=READ_ONLY,
    )
    def list_documents(
        projectId: ProjectFilter = None,  # noqa: N803
        kind: list[DocumentKind] | None = None,
        updatedSince: UpdatedSince = None,  # noqa: N803
        view: ViewArg = None,
    ) -> dict[str, Any]:
        filters = documents.DocumentFilter(
            project=projectId, kind=kind or [], updated_since=updatedSince
        )
        return run(
            lambda s, a: {
                "items": project_documents(
                    documents.list_documents(s, a, filters=filters), view or View.COMPACT
                )
            }
        )

    add_plan_tools(mcp, run)
    return mcp
