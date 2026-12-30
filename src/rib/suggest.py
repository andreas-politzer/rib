"""Package name hints from lists of well known packages, one per backend language.

`top_packages.txt` holds the 8,000 most downloaded names of PyPI (snapshot of December
2026, most downloaded first, from the public statistics at
https://hugovk.github.io/top-pypi-packages/). Typing mistakes nearly always aim at a
well known package, so this small offline list is enough to say "did you mean ...".
The npm list comes from the `npm-high-impact` package (MIT), the crates list holds the
4,000 most downloaded crates of crates.io, the Go, Java and Kotlin lists are kept by
hand.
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


_FILES = {
    "python": "top_packages.txt",
    "node": "top_packages_npm.txt",
    "rust": "top_packages_crates.txt",
    "go": "top_packages_go.txt",
    "java": "top_packages_java.txt",
    "kotlin": "top_packages_kotlin.txt",
}


@cache
def _names(language: str) -> tuple[str, ...]:
    if language not in _FILES:
        return ()
    text = Path(__file__).with_name(_FILES[language]).read_text(encoding="utf-8")
    return tuple(line for line in text.splitlines() if line)


def normalize(name: str, language: str = "python") -> str:
    """The form names are compared in. PyPI: lower case, runs of `-_.` become one `-`.
    crates.io: `-` and `_` are the same. npm and Go: lower case only."""
    pattern = {"python": r"[-_.]+", "rust": r"[-_]"}.get(language)
    return (re.sub(pattern, "-", name) if pattern else name).lower()


def _keys(name: str, language: str) -> tuple[str, ...]:
    """What a typed prefix may match. A Go module is also found by its short name
    (`cobra` finds `github.com/spf13/cobra`)."""
    if language in ("java", "kotlin"):
        # `guava` finds `com.google.guava:guava`.
        return (name.lower(), name.lower().split(":")[-1])
    if language != "go":
        return (normalize(name, language),)
    parts = name.lower().split("/")
    if len(parts) > 1 and re.fullmatch(r"v\d+", parts[-1]):
        parts.pop()
    return (name.lower(), parts[-1])


def requirement_name(requirement: str) -> str:
    """The package name of a requirement such as `rich>=13` or `uvicorn[standard]`."""
    return re.split(r"[\[<>=!~;\s]", requirement, maxsplit=1)[0]


def complete(
    prefix: str, limit: int = MAX_SUGGESTIONS, language: str = "python"
) -> list[str]:
    """Names that start with `prefix`, most downloaded first. Short input gives none."""
    wanted = normalize(prefix, language)
    if len(wanted) < MIN_PREFIX:
        return []
    hits = [
        name
        for name in _names(language)
        if any(key.startswith(wanted) for key in _keys(name, language))
    ]
    return hits[:limit]


def did_you_mean(name: str, limit: int = 3, language: str = "python") -> list[str]:
    """Known names that are close to a name that does not exist. Empty if `name` is
    itself in the list."""
    wanted = normalize(name, language)
    if not wanted:
        return []
    known = {key: entry for entry in _names(language) for key in _keys(entry, language)}
    if wanted in known:
        return []
    close = difflib.get_close_matches(wanted, list(known), n=limit, cutoff=_CUTOFF)
    return list(dict.fromkeys(known[item] for item in close))
