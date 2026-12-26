"""Small remembered state that is not a setting (`state.yaml`, next to `local.yaml`).

It holds the folder above the last project that was created (`last_parent`) and the
lists behind "My projects" (docs/contract.md, section 5.6): `known_projects` (projects
Rib created), `added_projects` (folders the user added) and `hidden_projects`. It is
kept apart from the settings on purpose: the user never edits it, and the settings
dialog never overwrites it.

Every write reads the file first and changes only its own keys, so one value never
wipes another. A file that cannot be read is treated as empty and then replaced.
"""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path
from typing import Any

import yaml

from .fsutil import atomic_write_text

LAST_PARENT = "last_parent"
KNOWN_PROJECTS = "known_projects"
ADDED_PROJECTS = "added_projects"
HIDDEN_PROJECTS = "hidden_projects"
DISMISSED_UPDATE = "dismissed_update"
HUB_LINKS = "docker_hub_links"


def _read(path: Path) -> dict[str, Any]:
    try:
        raw: Any = yaml.safe_load(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, yaml.YAMLError):
        return {}
    return raw if isinstance(raw, dict) else {}


def _update(path: Path, change: Callable[[dict[str, Any]], None]) -> None:
    """Read the file, let `change` edit the values, write all of it back. A failure is
    ignored: what is remembered here is a convenience, not a result."""
    data = _read(path)
    change(data)
    try:
        atomic_write_text(path, yaml.safe_dump(data, allow_unicode=True))
    except OSError:
        pass


def _paths(data: dict[str, Any], key: str) -> list[str]:
    value = data.get(key)
    if not isinstance(value, list):
        return []
    return [item for item in value if isinstance(item, str) and item.strip()]


def load_last_parent(path: Path) -> str | None:
    """The remembered folder, or None if there is none or the file cannot be read."""
    value = _read(path).get(LAST_PARENT)
    return value if isinstance(value, str) and value.strip() else None


def save_last_parent(path: Path, parent: Path) -> None:
    """Remember `parent`; the other values in the file stay."""
    _update(path, lambda data: data.__setitem__(LAST_PARENT, str(parent)))


def load_paths(path: Path, key: str) -> list[str]:
    """The stored list `key` (absolute paths as text); empty if there is none."""
    return _paths(_read(path), key)


def remember_path(path: Path, key: str, project: str) -> None:
    """Add `project` to the list `key` unless it is there already."""

    def change(data: dict[str, Any]) -> None:
        items = _paths(data, key)
        if project not in items:
            items.append(project)
        data[key] = items

    _update(path, change)


def save_paths(path: Path, key: str, items: list[str]) -> None:
    """Replace the list `key`; the other values in the file stay."""
    _update(path, lambda data: data.__setitem__(key, list(items)))


def load_dismissed_update(path: Path) -> str | None:
    """The Rib version whose update hint the user skipped, or None."""
    value = _read(path).get(DISMISSED_UPDATE)
    return value if isinstance(value, str) and value.strip() else None


def save_dismissed_update(path: Path, version: str) -> None:
    """Remember the skipped version; the other values in the file stay."""
    _update(path, lambda data: data.__setitem__(DISMISSED_UPDATE, version))


def load_links(path: Path, key: str) -> dict[str, list[str]]:
    """The stored map `key` (project path -> list of addresses); empty if there is none."""
    value = _read(path).get(key)
    if not isinstance(value, dict):
        return {}
    links: dict[str, list[str]] = {}
    for project, urls in value.items():
        if isinstance(project, str) and isinstance(urls, list):
            kept = [url for url in urls if isinstance(url, str) and url.strip()]
            if kept:
                links[project] = kept
    return links


def set_links(path: Path, key: str, project: str, urls: list[str]) -> None:
    """Replace the addresses of one project; the rest of the file stays."""

    def change(data: dict[str, Any]) -> None:
        links = load_links(path, key)
        links[project] = list(urls)
        data[key] = links

    _update(path, change)


def drop_links(path: Path, key: str, project: str, same: Callable[[str], bool]) -> bool:
    """Remove the addresses of every project for which `same(stored_path)` is true.
    True if something was removed."""
    removed = False

    def change(data: dict[str, Any]) -> None:
        nonlocal removed
        links = load_links(path, key)
        kept = {name: urls for name, urls in links.items() if not same(name)}
        removed = len(kept) != len(links)
        if removed:
            data[key] = kept

    _update(path, change)
    return removed
