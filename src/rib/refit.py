"""Compare a project with the template as it is now (docs/contract.md, section 5.7).

The project is only read. The template is rendered into a temporary folder with the
options the manifest recorded, and every file is looked at with three digests: what
Rib wrote (the manifest), what the project holds now, and what the template makes
today. Nothing is written into the project and nothing is run in it.
"""

from __future__ import annotations

import tempfile
from collections.abc import Mapping
from pathlib import Path, PurePosixPath
from typing import Any

from . import catalog
from .draft import validate_draft
from .errors import RibError
from .manifest import file_digest, project_files
from .projects import project_draft
from .render import copier_answers, create_project_dir, derive_names
from .system import template_revision

# Files whose content depends on something the manifest does not keep (the short
# description, the licence, the name in the licence) or that `uv add` rewrites after
# the template was rendered. A fresh render cannot be compared with them fairly, so
# they are named in the answer and never reported as different.
NOT_COMPARED = frozenset({"pyproject.toml", "README.md", "LICENSE", "AGENTS.md"})

SAME = "same"
TEMPLATE_NEWER = "template_newer"
YOURS = "yours"
BOTH_CHANGED = "both_changed"
NEW_IN_TEMPLATE = "new_in_template"
REMOVED_IN_TEMPLATE = "removed_in_template"
DELETED_BY_YOU = "deleted_by_you"
STATES = (
    TEMPLATE_NEWER,
    YOURS,
    BOTH_CHANGED,
    NEW_IN_TEMPLATE,
    REMOVED_IN_TEMPLATE,
    DELETED_BY_YOU,
)

MAX_PATH_CHARS = 500
_UNREADABLE = object()


def _not_possible(reason: str, **details: Any) -> RibError:
    return RibError(
        "diff_not_possible",
        "The project cannot be compared with the template.",
        {"reason": reason, **details},
    )


def _relative(raw: Any) -> str | None:
    """A manifest path that stays inside the project, or None. The manifest comes from
    a folder that may have been cloned from anywhere, so nothing in it is trusted."""
    if not isinstance(raw, str) or not raw or len(raw) > MAX_PATH_CHARS:
        return None
    if "\0" in raw or "\\" in raw or ":" in raw:
        return None
    path = PurePosixPath(raw)
    if path.is_absolute() or str(path) != raw:
        return None
    if any(part in ("", ".", "..") for part in path.parts):
        return None
    return raw


def _digest(root: Path, relative: str) -> Any:
    """The digest of a regular file inside the project, None where there is none (or
    it is a link, or a folder on the way is a link out of the project), or
    `_UNREADABLE`."""
    path = root / relative
    try:
        if path.is_symlink() or not path.is_file():
            return None
        if not path.resolve().is_relative_to(root):
            return None
        return file_digest(path)
    except OSError:
        return _UNREADABLE


def _answers(manifest: Mapping[str, Any]) -> tuple[dict[str, Any], list[str]]:
    """The Copier answers for the options of the manifest. Anything this version of
    Rib no longer accepts makes the comparison impossible: a render with other options
    would show differences that are not there."""
    options = manifest["options"]
    result = project_draft(dict(manifest))
    if result["dropped"]:
        raise _not_possible("options_not_supported", dropped=result["dropped"])
    try:
        draft = validate_draft(
            {
                **result["draft"],
                "project_name": options.get("project_name"),
                "readme_intro": options.get("readme_intro") or "",
            },
            catalog_ids=catalog.catalog_kinds(),
        )
    except RibError as error:
        raise _not_possible("options_not_supported", **error.details) from None
    render = manifest.get("render")
    render = render if isinstance(render, dict) else {}
    year = render.get("year")
    build_range = render.get("uv_build_range")
    answers = copier_answers(
        draft,
        derive_names(draft["project_name"]),
        uv_build_range=build_range if isinstance(build_range, str) else None,
        year=year if isinstance(year, int) and not isinstance(year, bool) else None,
    )
    return answers, list(draft["folders"])


def _new_files(
    template_dir: Path, answers: Mapping[str, Any], folders: list[str]
) -> dict[str, str]:
    with tempfile.TemporaryDirectory(prefix="rib-diff-") as scratch:
        target = Path(scratch) / "project"
        try:
            create_project_dir(template_dir, target, answers, folders)
            return project_files(target)
        except RibError:
            raise _not_possible("render_failed") from None
        except OSError:
            raise _not_possible("render_failed") from None


def _state(base: str | None, mine: str | None, new: str | None) -> str | None:
    """The state of one file, or None where there is nothing to say (it is gone from
    the manifest's list, the project and the template alike)."""
    if mine is None:
        if new is None:
            return None
        return DELETED_BY_YOU if base is not None else NEW_IN_TEMPLATE
    if base is None:  # the template has a file where the project already has one
        return SAME if mine == new else BOTH_CHANGED
    if new is None:
        return REMOVED_IN_TEMPLATE if mine == base else YOURS
    if mine == new:
        return SAME
    if mine == base:
        return TEMPLATE_NEWER
    if new == base:
        return YOURS
    return BOTH_CHANGED


def template_diff(
    template_dir: Path, folder: Path, manifest: Mapping[str, Any]
) -> dict[str, Any]:
    """The answer to `project_template_diff` for a project with a readable manifest."""
    current = template_revision(template_dir)
    if current == "none":
        raise _not_possible("template_missing")
    answers, folders = _answers(manifest)
    new = _new_files(template_dir, answers, folders)
    root = folder.resolve()

    base: dict[str, str] = {}
    listed = manifest.get("files")
    for raw, digest in (listed if isinstance(listed, dict) else {}).items():
        relative = _relative(raw)
        if relative is not None and isinstance(digest, str):
            base[relative] = digest

    files: list[dict[str, str]] = []
    counts = {state: 0 for state in (SAME, *STATES)}
    not_compared: list[str] = []
    for relative in sorted(set(base) | set(new)):
        if relative in NOT_COMPARED:
            not_compared.append(relative)
            continue
        mine = _digest(root, relative)
        if mine is _UNREADABLE:
            not_compared.append(relative)
            continue
        state = _state(base.get(relative), mine, new.get(relative))
        if state is None:
            continue
        counts[state] += 1
        if state != SAME:
            files.append({"path": relative, "state": state})
    revision = manifest.get("template_revision")
    return {
        "template_revision": {
            "project": revision if isinstance(revision, str) else None,
            "current": current,
        },
        "files": files,
        "counts": counts,
        "not_compared": not_compared,
    }
