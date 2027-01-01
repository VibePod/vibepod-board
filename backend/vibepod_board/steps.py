"""The steps of a task: the checkbox lines of its details, `- [ ] Write the intro`.

They live in the text on purpose. A person ticks them off in the plan, an agent edits them
like any other line of the details, and an export or a GitHub issue carries them along.
`src/client/plan/steps.ts` reads them the same way.
"""

import re
from dataclasses import dataclass

_STEP = re.compile(r"^\s*(?:[-*+]|\d+[.)])\s+\[([ xX])\]\s+(.*\S)\s*$")
_FENCE = re.compile(r"^\s*(```|~~~)")
_LINK = re.compile(r"!?\[([^\]]*)\]\([^)]*\)")
_EMPHASIS = re.compile(r"(\*\*|__|`|~~)")


@dataclass(frozen=True)
class Step:
    text: str
    done: bool


def plain(text: str) -> str:
    """Markdown as one line of plain text: links keep their text, emphasis marks go."""
    return _EMPHASIS.sub("", _LINK.sub(r"\1", text)).strip()


def parse_steps(details: str) -> list[Step]:
    steps: list[Step] = []
    fence: str | None = None
    for line in details.splitlines():
        if marker := _FENCE.match(line):
            # Inside a code block a checkbox is an example, not a step.
            if fence is None:
                fence = marker.group(1)
            elif fence == marker.group(1):
                fence = None
            continue
        if fence is None and (match := _STEP.match(line)):
            steps.append(Step(plain(match.group(2)), match.group(1) != " "))
    return steps
