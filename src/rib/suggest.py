"""Package name hints from a list of the most downloaded PyPI projects.

`top_packages.txt` holds the 8,000 most downloaded names of PyPI (snapshot of December
2026, most downloaded first, from the public statistics at
https://hugovk.github.io/top-pypi-packages/). Typing mistakes nearly always aim at a
well known package, so this small offline list is enough to say "did you mean ...".
Nothing here asks the network and nothing is sent anywhere.
"""

from __future__ import annotations

import difflib
import re
from functools import cache
from pathlib import Path

MIN_PREFIX = 3
MAX_SUGGESTIONS = 8
_CUTOFF = 0.8


@cache
def _names() -> tuple[str, ...]:
    text = Path(__file__).with_name("top_packages.txt").read_text(encoding="utf-8")
    return tuple(line for line in text.splitlines() if line)


def normalize(name: str) -> str:
    """The form PyPI compares names in: lower case, runs of `-_.` become one `-`."""
    return re.sub(r"[-_.]+", "-", name).lower()


def requirement_name(requirement: str) -> str:
    """The package name of a requirement such as `rich>=13` or `uvicorn[standard]`."""
    return re.split(r"[\[<>=!~;\s]", requirement, maxsplit=1)[0]


def complete(prefix: str, limit: int = MAX_SUGGESTIONS) -> list[str]:
    """Names that start with `prefix`, most downloaded first. Short input gives none."""
    wanted = normalize(prefix)
    if len(wanted) < MIN_PREFIX:
        return []
    hits = [name for name in _names() if normalize(name).startswith(wanted)]
    return hits[:limit]


def did_you_mean(name: str, limit: int = 3) -> list[str]:
    """Known names that are close to a name that does not exist. Empty if `name` is
    itself in the list."""
    wanted = normalize(name)
    if not wanted:
        return []
    known = {normalize(entry): entry for entry in _names()}
    if wanted in known:
        return []
    close = difflib.get_close_matches(wanted, list(known), n=limit, cutoff=_CUTOFF)
    return [known[item] for item in close]
