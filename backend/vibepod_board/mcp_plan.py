"""The MCP tools of the personal plan: a check-in reads it once and writes it in one or two
calls, however many tasks were named."""

from collections.abc import Callable
from typing import Annotated, Any

from fastmcp import FastMCP
from pydantic import Field
from sqlmodel import Session

from vibepod_board.access import AccessContext
from vibepod_board.api.models import PlanAdd, PlanMove, PlanState
from vibepod_board.plan_brief import change_brief, period_brief, today_brief
from vibepod_board.services import plan, plan_writes, planner
from vibepod_board.services.listing import BATCH_LIMIT

Run = Callable[[Callable[[Session, AccessContext], Any]], dict[str, Any]]
Several = Field(min_length=1, max_length=BATCH_LIMIT)
NUMBERS = (
    "1, 2 and 3 name the BIG 3 tasks, and any other bare number a task of the personal project."
)


def _changes(items: list[Any]) -> list[dict[str, Any]]:
    return [item.model_dump(exclude_unset=True, by_alias=False) for item in items]


def add_plan_tools(mcp: FastMCP, run: Run) -> None:
    def changed(write: Callable[[Session, AccessContext], list[Any]]) -> dict[str, Any]:
        def operation(session: Session, access: AccessContext) -> dict[str, Any]:
            tasks = write(session, access)
            return change_brief(tasks, plan.personal_plan(session, access))

        return run(operation)

    @mcp.tool(
        title="Get Today",
        description="The personal plan of the token's owner, across projects; start a check-in "
        "here. Returns the BIG 3 with the next open step of each, other work in progress, what "
        "needs a person (approved work without a pull request, questions of workers), what is "
        "due in the next seven days or late, what is left over from earlier weeks, and a few "
        f"quick tasks. Dates are on the owner's clock. {NUMBERS}",
        annotations={"readOnlyHint": True},
    )
    def get_today(
        full: Annotated[
            bool, Field(description="Also return BIG 5, this week, next week and later.")
        ] = False,
    ) -> dict[str, Any]:
        return run(lambda s, a: today_brief(plan.personal_plan(s, a), full))

    @mcp.tool(
        title="Plan Tasks",
        description="Say when tasks are to be done. Takes tasks of any project, several in one "
        "call, and applies all of them or none. In a week and in later they keep the order "
        "they are given in. A full big3 or big5 is refused with the names of its tasks: ask "
        "which one goes back to this week and name it in replace. Planning changes neither the "
        f"task nor its board, and nobody else sees it. {NUMBERS}",
    )
    def plan_tasks(items: Annotated[list[PlanMove], Several]) -> dict[str, Any]:
        return changed(lambda s, a: plan_writes.plan_tasks(s, a, _changes(items)))

    @mcp.tool(
        title="Set Task State",
        description='Start, pause, finish or reopen tasks, several in one call: "1 is done, '
        "14 is in progress\". Moves the card on the board of the task's project. A done task "
        "can have been done earlier: give completedAt. All numbers are read before anything "
        f"changes. {NUMBERS}",
        annotations={"idempotentHint": True},
    )
    def set_task_state(items: Annotated[list[PlanState], Several]) -> dict[str, Any]:
        return changed(lambda s, a: plan_writes.set_task_states(s, a, _changes(items)))

    @mcp.tool(
        title="Add Tasks",
        description="Add tasks to the personal project, or to another one, with priority, "
        "dates and a place in the plan, several in one call. Without a slot they go to this "
        "week. Something that is finished already is added with state done, and with "
        "completedAt if that was not just now.",
    )
    def add_tasks(items: Annotated[list[PlanAdd], Several]) -> dict[str, Any]:
        return changed(lambda s, a: plan_writes.add_tasks(s, a, _changes(items)))

    @mcp.tool(
        title="Get Period",
        description="What the token's owner finished in one planning period, by day and across "
        "projects, and for the current period what is left over from weeks that are over.",
        annotations={"readOnlyHint": True},
    )
    def get_period(
        period: Annotated[
            int, Field(le=0, description="0 for the current period, -1 for the one before it.")
        ] = 0,
    ) -> dict[str, Any]:
        def operation(session: Session, access: AccessContext) -> dict[str, Any]:
            settings = planner.planner_for(session, access).settings
            return period_brief(plan.plan_period(session, access, period), settings)

        return run(operation)
