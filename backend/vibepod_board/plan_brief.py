"""A personal plan in few words, for an agent that talks it through with its owner.

Dates are already on the owner's clock and lateness is counted in days, because an agent that
converts time zones itself gets one wrong sooner or later. Record ids are left out: every
plan tool takes the key or the number.
"""

from datetime import UTC, datetime
from typing import Any

from vibepod_board.enums import BoardColumn
from vibepod_board.plan_calendar import PlanCalendar, plan_calendar
from vibepod_board.schemas import PersonalPlan, PlanPeriod, PlanSettings, PlanTask

QUICK_SHOWN = 3
LATER_SHOWN = 30
# Columns that say more than todo, doing or done.
_TELLING = {BoardColumn.PLANNED, BoardColumn.REVIEW, BoardColumn.PR_READY}


def _calendar(settings: PlanSettings, now: datetime) -> PlanCalendar:
    return plan_calendar(now, settings.time_zone, settings.period_days, settings.period_end)


def task_brief(task: PlanTask, calendar: PlanCalendar) -> dict[str, Any]:
    brief: dict[str, Any] = {
        "number": task.position,
        "key": task.key,
        "title": task.title,
        "state": task.state,
        "column": task.column if task.column in _TELLING else None,
        "priority": task.priority,
        "slot": task.slot,
        "since": task.since.isoformat(),
        "assignee": task.assignee,
        "need": task.need,
        "question": task.question,
    }
    for name, moment in (("due", task.due_at), ("closes", task.closes_at)):
        if moment is not None:
            brief[name] = calendar.local(moment)
    if task.completed_at is not None:
        brief["completed"] = calendar.local(task.completed_at)
    elif task.due_at is not None and task.due_at < datetime.now(UTC):
        brief["daysLate"] = (calendar.today - calendar.day_of(task.due_at)).days
    if task.steps:
        open_steps = [step.text for step in task.steps if not step.done]
        brief["steps"] = f"{len(task.steps) - len(open_steps)} of {len(task.steps)} done"
        brief["nextStep"] = open_steps[0] if open_steps else None
    return {name: value for name, value in brief.items() if value is not None}


def today_brief(plan: PersonalPlan, full: bool = False) -> dict[str, Any]:
    calendar = _calendar(plan.settings, datetime.now(UTC))

    def briefs(tasks: list[PlanTask]) -> list[dict[str, Any]]:
        return [task_brief(task, calendar) for task in tasks]

    brief: dict[str, Any] = {
        "today": f"{plan.today:%A} {plan.today.isoformat()}",
        "timeZone": plan.settings.time_zone or "UTC",
        "period": {
            "start": plan.period.start.isoformat(),
            "end": plan.period.end.isoformat(),
            "day": (plan.today - plan.period.start).days + 1,
            "days": plan.settings.period_days,
            "done": plan.done_in_period,
        },
        "week": {"start": plan.week.start.isoformat(), "end": plan.week.end.isoformat()},
        "doneToday": plan.done_today,
        "big3": briefs(plan.big3),
        "freeBig3": plan.free_big3,
        "doing": briefs(plan.doing),
        "needsYou": briefs(plan.needs_you),
        "comingUp": briefs(plan.coming_up),
        "leftOver": briefs(plan.left_over),
        "quick": briefs(plan.quick[:QUICK_SHOWN]),
        "quickTotal": len(plan.quick),
    }
    if plan.hidden_big3:
        brief["big3OutOfReach"] = plan.hidden_big3
    if plan.settings.project is not None:
        brief["personalProject"] = plan.settings.project.key
    if full:
        brief |= {
            "big5": briefs(plan.big5),
            "thisWeek": briefs(plan.this_week),
            "nextWeek": briefs(plan.next_week),
            "later": briefs(plan.later[:LATER_SHOWN]),
            "laterTotal": len(plan.later),
        }
    return brief


def change_brief(tasks: list[PlanTask], plan: PersonalPlan) -> dict[str, Any]:
    """What a write changed, with the BIG 3 after it: their numbers may mean other tasks now."""
    calendar = _calendar(plan.settings, datetime.now(UTC))
    return {
        "tasks": [task_brief(task, calendar) for task in tasks],
        "big3": [
            {"number": task.position, "key": task.key, "title": task.title, "state": task.state}
            for task in plan.big3
        ],
        "freeBig3": plan.free_big3,
        "doneToday": plan.done_today,
    }


def period_brief(period: PlanPeriod, settings: PlanSettings) -> dict[str, Any]:
    calendar = _calendar(settings, datetime.now(UTC))
    brief: dict[str, Any] = {
        "start": period.period.start.isoformat(),
        "end": period.period.end.isoformat(),
        "done": period.done,
        "days": [
            {
                "day": f"{day.date:%A} {day.date.isoformat()}",
                "done": [f"{task.key} {task.title}" for task in day.items],
            }
            for day in period.days
        ],
        "hasEarlier": period.has_earlier,
    }
    if period.left_over is not None:
        brief["leftOver"] = [task_brief(task, calendar) for task in period.left_over]
    return brief
