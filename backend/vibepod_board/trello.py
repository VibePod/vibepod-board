"""Reading a Trello board from its JSON export: its lists and cards, and the day each finished
card was done.

Trello does not say when a card was done. It is worked out from what is there, best first: a
card named after a day that stands above it, the move into the list, and what is known for
certain: it was before the last thing that happened to the card, and before the day the list is
named after.
"""

import re
from collections.abc import Iterator, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, ValidationError
from pydantic.alias_generators import to_camel

from vibepod_board.errors import BadRequest
from vibepod_board.plan_calendar import PlanCalendar

# The line that tells which card a task came from, so that it is not imported again.
ORIGIN = "Imported from https://trello.com/c/"
_ORIGIN = re.compile(rf"^{re.escape(ORIGIN)}(\w+)", re.MULTILINE)
_LINK = re.compile(r"(?:https?://trello\.com/c/)?(\w+)(?:/.*)?")
_PRIORITY = re.compile(r"\s*\[([ABC])\]\s*(?=\S)", re.IGNORECASE)

_FULL_DATE = re.compile(r"(\d{1,2})\.(\d{1,2})\.(\d{4})|(\d{4})-(\d{2})-(\d{2})")
_DAY_AND_MONTH = re.compile(r"(\d{1,2})\.?\s+([^\W\d_]+)")
_MONTH_AND_YEAR = re.compile(r"([^\W\d_]+)\s+(\d{4})")
_MONTHS = (
    ("january", "januar", "jänner"),
    ("february", "februar", "feber"),
    ("march", "märz"),
    ("april",),
    ("may", "mai"),
    ("june", "juni"),
    ("july", "juli"),
    ("august",),
    ("september",),
    ("october", "oktober"),
    ("november",),
    ("december", "dezember"),
)
MIDDAY = time(12)
WEEK = timedelta(days=7)
# The weeks a list of finished cards can cover, which is also as long as the number of a day
# stands for one day only.
PERIOD = timedelta(days=28)


class _Export(BaseModel):
    """Takes what the import needs; Trello's export has a lot more."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class TrelloList(_Export):
    id: str
    name: str
    closed: bool = False
    pos: float = 0


class Label(_Export):
    name: str | None = None


class Attachment(_Export):
    name: str | None = None
    url: str


class Badges(_Export):
    comments: int = 0


class TrelloCard(_Export):
    id: str
    name: str
    desc: str | None = None
    closed: bool = False
    id_list: str
    short_link: str
    pos: float = 0
    due: AwareDatetime | None = None
    due_complete: bool = False
    date_last_activity: AwareDatetime | None = None
    labels: list[Label] = []
    attachments: list[Attachment] = []
    badges: Badges = Badges()

    @property
    def created_at(self) -> datetime:
        """An id of Trello begins with the second it was made in."""
        return _born(self.id)


class CheckItem(_Export):
    name: str
    state: str = "incomplete"
    pos: float = 0


class Checklist(_Export):
    id_card: str
    name: str | None = None
    pos: float = 0
    check_items: list[CheckItem] = []


class _Named(_Export):
    id: str | None = None


class ActionData(_Export):
    card: _Named | None = None
    made_in: _Named | None = Field(default=None, alias="list")
    list_after: _Named | None = None


class Action(_Export):
    type: str
    date: AwareDatetime
    data: ActionData = ActionData()


class TrelloBoard(_Export):
    name: str
    lists: list[TrelloList]
    cards: list[TrelloCard]
    checklists: list[Checklist] = []
    actions: list[Action] = []

    def cards_in(self, column: TrelloList) -> list[TrelloCard]:
        """The cards of a list from top to bottom, without the archived ones."""
        found = [card for card in self.cards if card.id_list == column.id and not card.closed]
        return sorted(found, key=lambda card: card.pos)


def read_board(export: bytes | str) -> TrelloBoard:
    try:
        return TrelloBoard.model_validate_json(export)
    except ValidationError as error:
        first = error.errors()[0]
        where = ".".join(str(part) for part in first["loc"])
        raise BadRequest(
            f"This is not the JSON export of a Trello board: {where or 'the file'}: {first['msg']}"
        ) from error


def _born(trello_id: str) -> datetime:
    try:
        return datetime.fromtimestamp(int(trello_id[:8], 16), UTC)
    except (ValueError, OverflowError, OSError) as error:
        raise BadRequest(f"Not an id of Trello: {trello_id}") from error


# --- the text of a card --------------------------------------------------------------


def short_link(reference: str) -> str:
    """The short link in `https://trello.com/c/AbCdEf12/7-write-the-talk`, or itself."""
    match = _LINK.fullmatch(reference.strip())
    if match is None:
        raise BadRequest(f"Not a link to a Trello card: {reference}")
    return match.group(1)


def origins(details: str) -> list[str]:
    """The short links of the cards a task was imported from."""
    return _ORIGIN.findall(details)


def title_and_priority(name: str) -> tuple[str, str | None]:
    """`[A] Write the talk` is the task "Write the talk" with the priority A."""
    title = " ".join(name.split())
    marked = _PRIORITY.match(title)
    return (title[marked.end() :], marked.group(1).upper()) if marked else (title, None)


def _attachment(attachment: Attachment) -> str:
    name = " ".join((attachment.name or "").split())
    if not name or name == attachment.url:
        return f"- {attachment.url}"
    return f"- [{name.replace('[', '(').replace(']', ')')}]({attachment.url})"


def _steps(checklist: Checklist) -> str:
    lines = [f"## {checklist.name or 'Steps'}", ""]
    for item in sorted(checklist.check_items, key=lambda item: item.pos):
        done = "x" if item.state == "complete" else " "
        lines.append(f"- [{done}] {' '.join(item.name.split())}")
    return "\n".join(lines)


def details_of(card: TrelloCard, checklists: Sequence[Checklist]) -> str:
    """The description, the attachments and where the task came from. The checklists come
    last, each under a heading of its own, because their items are the steps of the task."""
    parts = [
        (card.desc or "").strip(),
        "\n".join(_attachment(attachment) for attachment in card.attachments),
        f"{ORIGIN}{card.short_link}",
        *(_steps(checklist) for checklist in sorted(checklists, key=lambda found: found.pos)),
    ]
    return "\n\n".join(part for part in parts if part)


# --- when a card was done ------------------------------------------------------------


@dataclass(frozen=True)
class Completion:
    moment: datetime
    # Whether the export tells the day. Otherwise it is the last one it can have been.
    known: bool


def _date(year: int, month: int, day: int) -> date | None:
    try:
        return date(year, month, day)
    except ValueError:
        return None


def _full_date(match: re.Match[str] | None) -> date | None:
    if match is None:
        return None
    day, month, year, iso_year, iso_month, iso_day = match.groups()
    return _date(int(year or iso_year), int(month or iso_month), int(day or iso_day))


def day_card(card: TrelloCard) -> date | None:
    """The day of a card that is named after one and nothing else. It is a heading: the cards
    below it were done on that day."""
    return _full_date(_FULL_DATE.fullmatch(card.name.strip()))


def _month(name: str) -> int | None:
    name = name.lower()
    for number, names in enumerate(_MONTHS, start=1):
        if len(name) >= 3 and any(month.startswith(name) for month in names):
            return number
    return None


def last_day(name: str, around: date) -> date | None:
    """The last day of the period a list is named after: `Done (12 Dec)`, `Done (until 16
    Mai)` or `Dec 2026`. Without a year it is the one closest to `around`."""
    if full := _full_date(_FULL_DATE.search(name)):
        return full
    for match in _DAY_AND_MONTH.finditer(name):
        if month := _month(match[2]):
            years = (around.year - 1, around.year, around.year + 1)
            days = [found for year in years if (found := _date(year, month, int(match[1])))]
            return min(days, key=lambda day: abs(day - around), default=None)
    for match in _MONTH_AND_YEAR.finditer(name):
        if month := _month(match[1]):
            following = date(int(match[2]) + month // 12, month % 12 + 1, 1)
            return following - timedelta(days=1)
    return None


def _heading(written: date, last: date | None) -> date | None:
    """The day a day card means. When it is nowhere near the period of its list, its month or
    its year was mistyped, and the number of the day still tells which one it is."""
    if last is None or last - PERIOD < written <= last + WEEK:
        return written
    days = (last - timedelta(days=back) for back in range(PERIOD.days))
    return next((day for day in days if day.day == written.day), None)


def entered_list(board: TrelloBoard) -> dict[str, datetime]:
    """When each card came to the list it is in, by its id. Trello exports the last 1,000
    actions of a board, so this is not known for a card that has been there for long."""
    lists = {card.id: card.id_list for card in board.cards}
    entered: dict[str, datetime] = {}
    for action in sorted(board.actions, key=lambda action: action.date):
        data = action.data
        target = {"updateCard": data.list_after, "createCard": data.made_in}.get(action.type)
        if data.card and data.card.id and target and target.id == lists.get(data.card.id):
            entered[data.card.id] = action.date
    return entered


class FinishedList:
    """A list of cards that are done, newest first."""

    def __init__(
        self,
        column: TrelloList,
        cards: Sequence[TrelloCard],
        entered: Mapping[str, datetime],
        calendar: PlanCalendar,
    ) -> None:
        self.cards = cards
        self.entered = entered
        self.calendar = calendar
        # Day cards that were mistyped, with the day they are taken for.
        self.corrected: dict[str, date | None] = {}
        # A list is filled around the day it is named after, and the newest thing in it tells
        # which year that was.
        newest = max(
            _born(column.id),
            *(card.created_at for card in cards),
            *(entered[card.id] for card in cards if card.id in entered),
        )
        self.last = last_day(column.name, calendar.day_of(newest))

    def __iter__(self) -> Iterator[tuple[TrelloCard, Completion]]:
        heading: date | None = None
        for card in self.cards:
            if written := day_card(card):
                heading = _heading(written, self.last)
                if heading != written:
                    self.corrected[card.name] = heading
                continue
            yield card, self._completion(card, heading)

    def _midday(self, day: date) -> datetime:
        return datetime.combine(day, MIDDAY, self.calendar.zone).astimezone(UTC)

    def _completion(self, card: TrelloCard, heading: date | None) -> Completion:
        if heading is not None:
            return Completion(self._midday(heading), known=True)
        moved = self.entered.get(card.id)
        if moved is not None:
            # A card that came after the period ended was done in it and logged later.
            if self.last is not None and self.calendar.day_of(moved) > self.last:
                moved = self._midday(self.last)
            return Completion(moved, known=True)
        # It was done before the last thing that happened to it, and before the period ended.
        latest = [card.date_last_activity, self._midday(self.last) if self.last else None]
        moments = [moment for moment in latest if moment is not None]
        return Completion(min(moments, default=card.created_at), known=False)
