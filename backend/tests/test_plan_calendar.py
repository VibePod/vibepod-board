"""Weeks and periods follow from one known end, in the planner's time zone."""

from datetime import UTC, date, datetime, time

import pytest

from vibepod_board.errors import BadRequest
from vibepod_board.plan_calendar import PlanCalendar, Span, plan_calendar
from vibepod_board.steps import parse_steps

VIENNA = "Europe/Vienna"


def on(year: int, month: int, day: int, hour: int = 12) -> PlanCalendar:
    return plan_calendar(datetime(year, month, day, hour, tzinfo=UTC), VIENNA, None, None)


def test_a_period_has_two_weeks_and_ends_on_a_saturday() -> None:
    calendar = on(2027, 1, 1)

    assert calendar.period() == Span(date(2026, 12, 27), date(2027, 1, 9))
    assert calendar.this_week == Span(date(2026, 12, 27), date(2027, 1, 2))
    assert calendar.next_week == Span(date(2027, 1, 3), date(2027, 1, 9))
    assert calendar.period(-1) == Span(date(2026, 12, 13), date(2026, 12, 26))
    assert calendar.period(1) == Span(date(2027, 1, 10), date(2027, 1, 23))


@pytest.mark.parametrize(
    ("day", "week", "period"),
    [
        (date(2027, 1, 2), date(2027, 1, 2), date(2027, 1, 9)),
        (date(2027, 1, 3), date(2027, 1, 9), date(2027, 1, 9)),
        (date(2027, 1, 9), date(2027, 1, 9), date(2027, 1, 9)),
        (date(2027, 1, 10), date(2027, 1, 16), date(2027, 1, 23)),
        # Long before and long after the known end.
        (date(2023, 5, 27), date(2023, 5, 27), date(2023, 6, 3)),
        (date(2031, 3, 1), date(2031, 3, 1), date(2031, 3, 1)),
    ],
)
def test_every_day_belongs_to_one_week_and_one_period(day, week, period) -> None:
    calendar = on(day.year, day.month, day.day)

    assert calendar.this_week.end == week
    assert calendar.period().end == period
    assert day in calendar.this_week
    assert day in calendar.period()


def test_the_day_changes_at_midnight_where_the_planner_lives() -> None:
    assert on(2027, 1, 1, hour=22).today == date(2027, 1, 1)
    assert on(2027, 1, 1, hour=23).today == date(2027, 1, 2)
    assert on(2027, 1, 1).day_of(datetime(2027, 1, 5, 23, 30, tzinfo=UTC)) == date(2027, 1, 6)
    assert on(2027, 1, 1).start_of(date(2027, 7, 1)) == datetime(2027, 6, 30, 22, tzinfo=UTC)


def test_reads_dates_the_way_people_write_them() -> None:
    calendar = on(2027, 1, 1)
    evening = time(23, 59)

    def read(value):
        return calendar.moment(value, "dueAt", evening)

    assert read("2027-01-06") == datetime(2027, 1, 6, 22, 59, tzinfo=UTC)
    assert read("2027-01-06T17:30") == datetime(2027, 1, 6, 16, 30, tzinfo=UTC)
    assert read("2027-07-06T17:30") == datetime(2027, 7, 6, 15, 30, tzinfo=UTC)
    assert read("2027-01-06T17:30:00Z") == datetime(2027, 1, 6, 17, 30, tzinfo=UTC)
    assert read(" ") is None
    assert read(None) is None
    with pytest.raises(BadRequest, match="dueAt must be an ISO date or timestamp: soon"):
        read("soon")
    assert calendar.local(datetime(2027, 1, 6, 16, 30, tzinfo=UTC)) == "2027-01-06T17:30+01:00"


def test_refuses_a_time_zone_nobody_lives_in() -> None:
    with pytest.raises(BadRequest, match="Unknown time zone: Europe/Atlantis"):
        plan_calendar(datetime.now(UTC), "Europe/Atlantis", None, None)
    with pytest.raises(BadRequest, match="Unknown time zone"):
        plan_calendar(datetime.now(UTC), "../etc/passwd", None, None)


def test_steps_are_the_checkbox_lines_of_the_details() -> None:
    details = """Second post of the series.

- [x] Copy the **draft** into the blog repo
* [ ] Add the [diagram](https://example.com/d.png), or drop `its` line
  1. [X] Nested and numbered
- [] Not a step
- [ ]
- plain item

```
- [ ] an example
```
+ [ ] Build and deploy
"""
    assert [(step.text, step.done) for step in parse_steps(details)] == [
        ("Copy the draft into the blog repo", True),
        ("Add the diagram, or drop its line", False),
        ("Nested and numbered", True),
        ("Build and deploy", False),
    ]
    assert parse_steps("") == []
