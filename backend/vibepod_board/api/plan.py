from fastapi import APIRouter, status

from vibepod_board.api.models import PlanAdds, PlanMoves, PlanSettingsUpdate, PlanStates
from vibepod_board.api.responses import Item
from vibepod_board.auth import AccessDep, MemberDep
from vibepod_board.db import SessionDep
from vibepod_board.schemas import (
    PersonalPlan,
    PlanChange,
    PlanPeriod,
    PlanSettings,
    PlanTaskPage,
)
from vibepod_board.services import plan, plan_task, plan_writes, planner

router = APIRouter(prefix="/api/plan", tags=["plan"])


@router.get("")
def get_plan(session: SessionDep, access: AccessDep) -> PersonalPlan:
    """The caller's own plan, across their projects. A token reads the plan of its owner, as
    far as its projects reach."""
    return plan.personal_plan(session, access)


@router.get("/period")
def get_period(session: SessionDep, access: AccessDep, offset: int = 0) -> PlanPeriod:
    """What was finished in a period, by day. `offset` is 0 for the current period and -1 for
    the one before it."""
    return plan.plan_period(session, access, offset)


@router.get("/tasks/{task}")
def get_task(task: str, session: SessionDep, access: AccessDep) -> PlanTaskPage:
    """One task with its place in the plan, its details and the notes linked to it. Takes an
    id, a key, or a number as the plan uses them."""
    return plan_task.task_page(session, access, task)


@router.patch("/settings")
def update_settings(
    body: PlanSettingsUpdate, session: SessionDep, member: MemberDep
) -> Item[PlanSettings]:
    """How the caller plans. Only given fields change; an empty `project` or `timeZone`
    clears it."""
    changes = body.model_dump(exclude_unset=True, by_alias=False)
    return Item(item=planner.update_settings(session, member, **changes))


@router.post("/tasks", status_code=status.HTTP_201_CREATED)
def add_tasks(body: PlanAdds, session: SessionDep, access: AccessDep) -> PlanChange:
    """Adds tasks with their place in the plan, or tasks that are done already."""
    items = plan_writes.add_tasks(session, access, body.changes())
    return PlanChange(items=items, plan=plan.personal_plan(session, access))


@router.post("/moves")
def plan_tasks(body: PlanMoves, session: SessionDep, access: AccessDep) -> PlanChange:
    """Gives tasks their place in the plan, or takes them out with the slot `none`. A full
    BIG 3 or BIG 5 answers 409 and names its tasks; `replace` swaps one of them out."""
    items = plan_writes.plan_tasks(session, access, body.changes())
    return PlanChange(items=items, plan=plan.personal_plan(session, access))


@router.post("/states")
def set_states(body: PlanStates, session: SessionDep, access: AccessDep) -> PlanChange:
    """Starts, pauses, finishes or reopens tasks."""
    items = plan_writes.set_task_states(session, access, body.changes())
    return PlanChange(items=items, plan=plan.personal_plan(session, access))
