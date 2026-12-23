"""Move a listed project to the system trash (docs/contract.md, section 5.16).

Rib never deletes a project for good. The folder goes to the trash of the operating
system, and only if nothing doubtful is left: the target is checked once more at the
moment of the action, not only when the dialog opened. Anything that could hit the
wrong folder is refused with a reason.
"""

from __future__ import annotations

import os
import unicodedata
from collections.abc import Callable, Iterable
from pathlib import Path
from typing import Any

from .errors import RibError
from .messages import text
from .projects import ProjectBook, project_status
from .tools import Tools

Trasher = Callable[[Path], None]

BLOCKERS = ("linked", "other_drive", "protected", "contains_projects")


def system_trash(path: Path) -> None:
    """Move a folder to the trash of the operating system. Raises on any problem."""
    from send2trash import send2trash

    send2trash(str(path))


def _same(left: Path, right: Path) -> bool:
    return os.path.normcase(str(left)) == os.path.normcase(str(right))


def _inside(folder: Path, parent: Path) -> bool:
    """`folder` is `parent` or below it (whole path parts, never text prefixes)."""
    try:
        return folder == parent or folder.is_relative_to(parent)
    except (OSError, ValueError):
        return False


def _device(path: Path) -> int | None:
    try:
        return os.stat(path).st_dev
    except OSError:
        return None


def _resolved(path: Path) -> Path | None:
    try:
        return path.resolve()
    except (OSError, RuntimeError, ValueError):
        return None


def delete_blocker(
    book: ProjectBook, entry: dict[str, Any], home: Path, protected: Iterable[Path]
) -> str | None:
    """Why this project must not be moved to the trash, or None.

    - `linked`: the folder, or a part of its path, is a link. What the user sees is not
      what would move.
    - `other_drive`: another drive than the home folder (an external or network drive).
      The trash of such a drive is not reliable, and Rib never copies a project across
      drives.
    - `protected`: the folder is, or contains, the home folder, the project folder Rib
      searches, or a folder Rib keeps its own data in.
    - `contains_projects`: another listed project lies inside.
    """
    folder = Path(entry["path"])
    if book.reached_by_link(entry["path"]):
        return "linked"
    mine, theirs = _device(folder), _device(home)
    if mine is None or theirs is None or mine != theirs:
        return "other_drive"
    for item in (home, *protected):
        resolved = _resolved(item)
        if resolved is not None and _inside(resolved, folder):
            return "protected"
    for other in book.listing():
        path = Path(other["path"])
        if not _same(path, folder) and _inside(path, folder):
            return "contains_projects"
    return None


def _blocked(reason: str, entry: dict[str, Any]) -> RibError:
    return RibError(
        "delete_blocked",
        text("error.delete_blocked"),
        {"reason": reason, "path": entry["path"]},
    )


def folder_name(entry: dict[str, Any]) -> str:
    return Path(entry["path"]).name


def delete_preview(
    book: ProjectBook,
    tools: Tools,
    raw: Any,
    home: Path,
    protected: Iterable[Path],
) -> dict[str, Any]:
    """`project_delete_preview`: what the dialog shows. Writes nothing."""
    entry = book.find(raw)
    blocked = delete_blocker(book, entry, home, protected)
    git: dict[str, Any] | None = None
    if blocked is None:
        git = project_status(tools, Path(entry["path"]))["git"]
    return {
        "path": entry["path"],
        "display_path": entry["display_path"],
        "name": folder_name(entry),
        "blocked": blocked,
        "git": git,
    }


def _same_name(typed: Any, wanted: str) -> bool:
    return isinstance(typed, str) and unicodedata.normalize(
        "NFC", typed
    ) == unicodedata.normalize("NFC", wanted)


def trash_project(
    book: ProjectBook,
    raw: Any,
    confirm_name: Any,
    home: Path,
    protected: Iterable[Path],
    trasher: Trasher = system_trash,
) -> dict[str, Any]:
    """`delete_project`: check again, then move the folder to the trash.

    The list is built from the disk again and every check runs again, so nothing from
    the moment the dialog opened is trusted. The project leaves the stored lists only
    after the folder is really gone. Failures never fall back to deleting for good.
    """
    entry = book.find(raw)
    name = folder_name(entry)
    if not _same_name(confirm_name, name):
        raise RibError(
            "name_mismatch", text("error.name_mismatch"), {"path": entry["path"]}
        )
    blocked = delete_blocker(book, entry, home, protected)
    if blocked is not None:
        raise _blocked(blocked, entry)
    folder = Path(entry["path"])
    failure: str | None = None
    try:
        trasher(folder)
    except Exception as error:  # noqa: BLE001 - the trash library raises its own errors
        failure = type(error).__name__
    still_there = folder.exists()
    if failure is None and not still_there:
        book.forget(entry["path"])
        return {"trashed": True, "name": name}
    if still_there:
        raise RibError(
            "trash_failed",
            text("error.trash_failed"),
            {"path": entry["path"], "reason": failure or "not_moved"},
        )
    # An error, but the folder is gone: it may sit somewhere in the trash.
    book.forget(entry["path"])
    raise RibError(
        "trash_uncertain",
        text("error.trash_uncertain"),
        {"path": entry["path"], "reason": failure},
    )
