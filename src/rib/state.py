"""Small remembered state that is not a setting (`state.yaml`, next to `local.yaml`).

Today it holds one value: the folder above the last project that was created. The next
start offers that folder again. It is kept apart from the settings on purpose: the user
never edits it, and the settings dialog never overwrites it.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import yaml

from .fsutil import atomic_write_text

LAST_PARENT = "last_parent"


def load_last_parent(path: Path) -> str | None:
    """The remembered folder, or None if there is none or the file cannot be read."""
    try:
        raw: Any = yaml.safe_load(path.read_text(encoding="utf-8"))
    except (OSError, yaml.YAMLError):
        return None
    value = raw.get(LAST_PARENT) if isinstance(raw, dict) else None
    return value if isinstance(value, str) and value.strip() else None


def save_last_parent(path: Path, parent: Path) -> None:
    """Remember `parent`. A failure is ignored: this is a convenience, not a result."""
    try:
        atomic_write_text(
            path, yaml.safe_dump({LAST_PARENT: str(parent)}, allow_unicode=True)
        )
    except OSError:
        pass
