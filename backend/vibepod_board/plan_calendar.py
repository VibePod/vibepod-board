"""The days of a personal plan: what today is where the planner lives, and which week and
which period it belongs to.

One known last day of a period is all that is stored. Every other period and every week
follows from it, so nothing has to run when a week or a period ends. A week ends on the same
weekday as a period, so a period always holds whole weeks.
"""

from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta, tzinfo
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from vibepod_board.errors import BadRequest

DEFAULT_TIME_ZONE = "UTC"
DEFAULT_PERIOD_DAYS = 14
# A Saturday, so weeks run from Sunday to Saturday.
DEFAULT_PERIOD_END = date(2027, 1, 9)
PERIOD_LENGTHS = (7, 14, 21, 28)


@dataclass(frozen=True)
class Span:
    """Whole days, the last one included."""

    start: date
    end: date

    def __contains__(self, day: date) -> bool:
        return self.start <= day <= self.end


def zone_named(name: str | None) -> tzinfo:
    if not name or name == DEFAULT_TIME_ZONE:
        return UTC
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError, OSError) as error:
        raise BadRequest(f"Unknown time zone: {name}") from error


def assert_period_days(days: int) -> int:
    if days not in PERIOD_LENGTHS:
        lengths = ", ".join(str(length) for length in PERIOD_LENGTHS)
        raise BadRequest(f"A period has whole weeks: {lengths} days, not {days}")
    return days


@dataclass(frozen=True)
class PlanCalendar:
    zone: tzinfo
    today: date
    period_end: date = DEFAULT_PERIOD_END
    period_days: int = DEFAULT_PERIOD_DAYS

    def _span(self, day: date, length: int) -> Span:
        """The span of `length` days around `day`, counted from the known end."""
        end = day + timedelta(days=(self.period_end - day).days % length)
        return Span(end - timedelta(days=length - 1), end)

    @property
    def this_week(self) -> Span:
        return self._span(self.today, 7)

    @property
    def next_week(self) -> Span:
        return self._span(self.this_week.end + timedelta(days=1), 7)

    def period(self, offset: int = 0) -> Span:
        """The current period, or one `offset` periods later (earlier when negative)."""
        return self._span(self.today + timedelta(days=offset * self.period_days), self.period_days)

    def day_of(self, moment: datetime) -> date:
        return moment.astimezone(self.zone).date()

    def start_of(self, day: date) -> datetime:
        """Midnight at the beginning of the day."""
        return datetime.combine(day, time.min, self.zone).astimezone(UTC)

    def local(self, moment: datetime) -> str:
        """The moment as a clock on the planner's wall shows it, with its UTC offset."""
        return moment.astimezone(self.zone).isoformat(timespec="minutes")

    def moment(self, value: str | datetime | None, name: str, at: time) -> datetime | None:
        """A date or timestamp given to the plan. Without an offset it is in the planner's
        time zone, and a plain date means the time `at` on that day. Blank means none."""
        if value is None or (isinstance(value, str) and not value.strip()):
            return None
        if isinstance(value, str):
            text = value.strip()
            try:
                value = datetime.combine(date.fromisoformat(text), at)
            except ValueError:
                try:
                    value = datetime.fromisoformat(text)
                except ValueError as error:
                    raise BadRequest(f"{name} must be an ISO date or timestamp: {text}") from error
        if value.tzinfo is None:
            value = value.replace(tzinfo=self.zone)
        return value.astimezone(UTC)


def plan_calendar(
    now: datetime, zone: str | None, period_days: int | None, period_end: date | None
) -> PlanCalendar:
    clock = zone_named(zone)
    return PlanCalendar(
        zone=clock,
        today=now.astimezone(clock).date(),
        period_end=period_end or DEFAULT_PERIOD_END,
        period_days=period_days or DEFAULT_PERIOD_DAYS,
    )
