"""Facts about the frontend part (docs/contract-frontend-draft.md).

The minimum version of Node comes from the catalog (per framework), never from a
number written into the check.
"""

from __future__ import annotations

import re

_VERSION = re.compile(r"v?(\d+)\.(\d+)(?:\.(\d+))?")


def parse_version(text: str) -> tuple[int, int, int] | None:
    """`v22.12.0` or `10.9.0` as numbers, or None if it does not look like a version."""
    match = _VERSION.search(text.strip())
    if not match:
        return None
    major, minor, patch = match.groups()
    return int(major), int(minor), int(patch or 0)


def at_least(found: str, required: str) -> bool | None:
    """Is `found` at least `required`? None if either cannot be read."""
    have, need = parse_version(found), parse_version(required)
    if have is None or need is None:
        return None
    return have >= need
