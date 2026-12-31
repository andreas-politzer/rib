"""Compare a project with the template, add options to it and take over template files
(docs/contract.md, sections 5.7, 5.8 and 5.9).

The comparison only reads. The template is rendered into a temporary folder with the
options the manifest recorded, and every file is looked at with three digests: what
Rib wrote (the manifest), what the project holds now, and what the template makes
today. Nothing is written into the project and nothing is run in it.

Adding an option (`ci`, `dockerfile`, `agents_md`) only ever creates files that are
not there yet: a file that exists, a link or a folder in the way is left alone and
reported. Nothing is deleted or overwritten.

Taking over template files replaces a file only where the project still holds it as Rib
wrote it, and only on a branch of its own in a Git repository.
"""

from __future__ import annotations

import copy
import os
import shutil
import tempfile
from collections.abc import Callable, Iterator, Mapping, Sequence
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path, PurePosixPath, PureWindowsPath
from typing import Any

from . import catalog, hooks
from .backends import GO, JAVA, JVM, NODE, RUST, expand_check
from .branches import BRANCH, contains, merged_branches
from .draft import validate_draft
from .errors import RibError
from .manifest import (
    MANIFEST_PATH,
    file_digest,
    manifest_text,
    project_files,
    rib_version,
)
from .messages import text
from .projects import EXTRAS, project_draft, project_status
from .render import copier_answers, create_project_dir, derive_names
from .system import template_revision
from .tools import Tools, program

# Files whose content depends on something the manifest does not keep (the short
# description, the licence, the name in the licence) or that `uv add` rewrites after
# the template was rendered. A fresh render cannot be compared with them fairly, so
# they are named in the answer and never reported as different.
NOT_COMPARED = frozenset({"pyproject.toml", "README.md", "LICENSE", "AGENTS.md"})
# `go get` writes the drivers of a new project into go.mod, so a fresh render is no fair
# comparison and taking it over would drop them.
HAND_ONLY = NOT_COMPARED | {"go.mod"}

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


def _answers(
    manifest: Mapping[str, Any], enable: Sequence[str] = ()
) -> tuple[dict[str, Any], list[str]]:
    """The Copier answers for the options of the manifest, with the options in `enable`
    switched on. Anything this version of Rib no longer accepts makes the comparison
    impossible: a render with other options would show differences that are not
    there."""
    options = manifest["options"]
    result = project_draft(dict(manifest))
    if result["dropped"]:
        raise _not_possible("options_not_supported", dropped=result["dropped"])
    # The identifier of a desktop app belongs to this project: `project_draft` leaves
    # it out (a new project derives its own), but the comparison needs the old one.
    stored = options.get("template_options", {}).get("desktop_identifier")
    identifier = {"desktop_identifier": stored} if isinstance(stored, str) else {}
    try:
        draft = validate_draft(
            {
                **result["draft"],
                "template_options": {
                    **result["draft"]["template_options"],
                    **identifier,
                    **dict.fromkeys(enable, True),
                },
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


def _render(
    template_dir: Path, target: Path, answers: Mapping[str, Any], folders: list[str]
) -> None:
    try:
        create_project_dir(template_dir, target, answers, folders)
    except (RibError, OSError):
        raise _not_possible("render_failed") from None


def _new_files(
    template_dir: Path, answers: Mapping[str, Any], folders: list[str]
) -> dict[str, str]:
    with tempfile.TemporaryDirectory(prefix="rib-diff-") as scratch:
        target = Path(scratch) / "project"
        _render(template_dir, target, answers, folders)
        return project_files(target)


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
        if relative in HAND_ONLY:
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


# --- adding options (docs/contract.md, section 5.8) ------------------------------------

ADDITIONS = EXTRAS
BRANCH_TRIES = 99
CHECK_TIMEOUT = 900
STEPS = (
    "check_state",
    "create_branch",
    "write_files",
    "write_manifest",
    "run_checks",
)

Emit = Callable[[dict[str, Any]], None]


def _blocked(reason: str, **details: Any) -> RibError:
    return RibError(
        "refit_blocked",
        text("error.refit_blocked"),
        {"reason": reason, **details},
    )


def available_additions(manifest: Mapping[str, Any]) -> list[str]:
    """The options that this project does not have switched on yet."""
    template = manifest["options"].get("template_options")
    template = template if isinstance(template, dict) else {}
    return [name for name in ADDITIONS if template.get(name) is not True]


def checked_options(raw: Any, manifest: Mapping[str, Any]) -> list[str]:
    """The options to add, in the order of `ADDITIONS`: a list of known ids, none of them
    on already."""
    if (
        not isinstance(raw, list)
        or not raw
        or any(not isinstance(item, str) or item not in ADDITIONS for item in raw)
    ):
        raise RibError(
            "invalid_request",
            text("error.invalid_request"),
            {
                "reason": "options must be a list of ci, dockerfile, agents_md or dependabot",
                "field": "options",
            },
        )
    chosen = [name for name in ADDITIONS if name in raw]
    already = [name for name in chosen if name not in available_additions(manifest)]
    if already:
        raise _blocked("already_enabled", options=already)
    return chosen


def _in_the_way(root: Path, relative: str) -> str | None:
    """Why a new file cannot go to `relative`: `exists` (a file, a folder or a link is
    there), `link` (a folder on the way is a link) or `not_a_folder` (a file is where a
    folder should be). None where the way is free."""
    path = root
    for part in PurePosixPath(relative).parts[:-1]:
        path = path / part
        if path.is_symlink():
            return "link"
        if not path.exists():
            break
        if not path.is_dir():
            return "not_a_folder"
    target = root / relative
    if target.is_symlink() or target.exists():
        return "exists"
    return None


@dataclass
class Plan:
    source: Path  # the project as the template makes it with the options switched on
    digests: dict[str, str]  # of every file there
    add: list[str]  # the files that are new and have a free way
    skip: list[dict[str, str]]  # the new files with something in the way
    answers: dict[str, Any]


@contextmanager
def plan_addition(
    template_dir: Path,
    folder: Path,
    manifest: Mapping[str, Any],
    options: Sequence[str],
) -> Iterator[Plan]:
    """Render the project twice, as it is and with `options` switched on. The files only
    the second one has are the addition; a file that both have but that differs (the
    README, say) is not part of it. The rendered folder lives until the block ends."""
    if template_revision(template_dir) == "none":
        raise _not_possible("template_missing")
    old_answers, folders = _answers(manifest)
    new_answers, _ = _answers(manifest, options)
    root = folder.resolve()
    with tempfile.TemporaryDirectory(prefix="rib-add-") as scratch:
        old_dir = Path(scratch) / "old"
        new_dir = Path(scratch) / "new"
        _render(template_dir, old_dir, old_answers, folders)
        _render(template_dir, new_dir, new_answers, folders)
        old = project_files(old_dir)
        new = project_files(new_dir)
        add: list[str] = []
        skip: list[dict[str, str]] = []
        for relative in sorted(set(new) - set(old)):
            reason = _in_the_way(root, relative)
            if reason is None:
                add.append(relative)
            else:
                skip.append({"path": relative, "reason": reason})
        yield Plan(new_dir, new, add, skip, new_answers)


def planned_checks(answers: Mapping[str, Any]) -> list[tuple[str, list[str], str]]:
    """The checks that run after the addition: name, command, folder (relative)."""
    checks: list[tuple[str, list[str], str]] = []
    if answers.get("python"):
        checks += [
            ("pytest", ["uv", "run", "pytest", "-q"], ""),
            ("ruff", ["uv", "run", "ruff", "check", "."], ""),
            ("ty", ["uv", "run", "ty", "check"], ""),
        ]
    if answers.get("node"):
        checks += [
            (name, [program(command[0]), *command[1:]], "")
            for name, command in NODE.checks
        ]
    if answers.get("rust"):
        checks += [
            (name, [program(command[0]), *command[1:]], "")
            for name, command in RUST.checks
        ]
    if answers.get("go"):
        checks += [
            (name, [program(command[0]), *command[1:]], "")
            for name, command in GO.checks
        ]
    if any(answers.get(name) for name in JVM):
        checks += [(name, list(command), "") for name, command in JAVA.checks]
    if answers.get("frontend"):
        npm = program("npm")
        folder = str(answers.get("frontend_dir") or "")
        checks += [
            ("lint", [npm, "run", "lint"], folder),
            ("test", [npm, "test"], folder),
            ("build", [npm, "run", "build"], folder),
        ]
    return checks


def _git_state(tools: Tools, folder: Path) -> dict[str, Any]:
    git = project_status(tools, folder)["git"]
    return {key: git[key] for key in ("is_repo", "branch", "detached", "dirty")}


def _block_reason(git: Mapping[str, Any], without_git: bool) -> str | None:
    if not git["is_repo"]:
        return None if without_git else "not_a_repo"
    if git["detached"] is True:
        return "detached"
    if git["branch"] is None or git["dirty"] is None:
        return "git_unknown"
    if git["dirty"]:
        return "dirty"
    return None


def _free_branch(tools: Tools, folder: Path) -> str | None:
    """The first name of Rib's branches that can be taken: one that does not exist, or
    one whose commits are all part of the current branch already."""

    def known(ref: str) -> bool:
        probe = tools.capture(
            ["git", "--no-optional-locks", "rev-parse", "--verify", "--quiet", ref],
            cwd=folder,
        )
        return probe.returncode == 0

    merged = {name for name, _ in merged_branches(tools, folder, "HEAD")}
    for number in range(1, BRANCH_TRIES + 1):
        name = BRANCH if number == 1 else f"{BRANCH}-{number}"
        if known(f"refs/heads/{name}") and name not in merged:
            continue
        # A branch of that name on the remote with commits of its own would make the
        # push of the new one fail.
        remote = f"refs/remotes/origin/{name}"
        if known(remote) and not contains(tools, folder, remote, "HEAD"):
            continue
        return name
    return None


def _drop_merged(tools: Tools, folder: Path, name: str) -> None:
    """Make room for `git switch -c <name>` when the name is an old, merged branch."""
    if name in {known for known, _ in merged_branches(tools, folder, "HEAD")}:
        tools.capture(["git", "branch", "-D", name], cwd=folder)


def addition_preview(
    tools: Tools,
    template_dir: Path,
    folder: Path,
    manifest: Mapping[str, Any],
    raw_options: Any,
    *,
    without_git: bool = False,
) -> dict[str, Any]:
    """The answer to `project_addition_preview`: what would be added, what stands in the
    way, and whether the project is in a state to take it. Nothing is written."""
    git = _git_state(tools, folder)
    result: dict[str, Any] = {
        "available": available_additions(manifest),
        "options": [],
        "would_add": [],
        "would_skip": [],
        "git": git,
        "blocked": None,
        "branch": None,
        "checks": [],
    }
    if raw_options is None:
        result["blocked"] = _block_reason(git, without_git)
        return result
    options = checked_options(raw_options, manifest)
    with plan_addition(template_dir, folder, manifest, options) as plan:
        result["options"] = options
        result["would_add"] = list(plan.add)
        result["would_skip"] = list(plan.skip)
        result["checks"] = [name for name, _, _ in planned_checks(plan.answers)]
    reason = _block_reason(git, without_git)
    if reason is None and not result["would_add"]:
        reason = "nothing_to_add"
    if reason is None and git["is_repo"]:
        result["branch"] = _free_branch(tools, folder)
        if result["branch"] is None:
            reason = "branch_taken"
    result["blocked"] = reason
    return result


def _make_folders(folder: Path, made: list[Path]) -> None:
    missing: list[Path] = []
    current = folder
    while not current.exists():
        missing.append(current)
        current = current.parent
    for path in reversed(missing):
        path.mkdir()
        made.append(path)


def _replace_manifest(root: Path, data: Mapping[str, Any]) -> None:
    path = root / MANIFEST_PATH
    temp = path.with_name(path.name + ".tmp")
    try:
        temp.write_text(manifest_text(data), encoding="utf-8", newline="\n")
        os.replace(temp, path)
    finally:
        temp.unlink(missing_ok=True)


def _write_replacing(path: Path, data: bytes) -> None:
    """Replace `path` with `data` in one step (a temporary file next to it, then a
    rename), keeping the permissions of the file that was there."""
    temp = path.with_name(path.name + ".rib-tmp")
    try:
        temp.write_bytes(data)
        if path.exists():
            try:
                shutil.copymode(path, temp)
            except OSError:
                pass
        os.replace(temp, path)
    finally:
        temp.unlink(missing_ok=True)


def _roll_back(
    tools: Tools,
    folder: Path,
    created: list[Path],
    made: list[Path],
    branch: str | None,
    previous: str | None,
    manifest_backup: bytes | None = None,
    replaced: Mapping[Path, bytes] | None = None,
) -> bool:
    """Take back what this request made: its new files, its new folders, its new
    branch, the files it replaced and the manifest it replaced. Never touches anything
    else. True if all of it worked."""
    complete = True
    for path, data in reversed(list((replaced or {}).items())):
        try:
            _write_replacing(path, data)
        except OSError:
            complete = False
    if manifest_backup is not None:
        path = folder / MANIFEST_PATH
        temp = path.with_name(path.name + ".tmp")
        try:
            temp.write_bytes(manifest_backup)
            os.replace(temp, path)
        except OSError:
            complete = False
        finally:
            temp.unlink(missing_ok=True)
    for path in reversed(created):
        try:
            path.unlink()
        except OSError:
            complete = False
    for path in reversed(made):
        try:
            path.rmdir()
        except OSError:
            complete = False
    if branch is not None and previous is not None:
        back = tools.capture(["git", "switch", previous], cwd=folder)
        if (
            not back.ok
            or not tools.capture(["git", "branch", "-d", branch], cwd=folder).ok
        ):
            complete = False
    return complete


def add_to_project(
    tools: Tools,
    template_dir: Path,
    folder: Path,
    manifest: Mapping[str, Any],
    raw_options: Any,
    *,
    without_git: bool,
    run_checks: bool,
    emit: Emit,
    request_id: Any,
) -> dict[str, Any]:
    """The answer to `add_to_project`. Creates only files that are not there, on a new
    branch of its own, records them in the manifest, then runs the checks. Commits and
    pushes stay with the user."""

    def progress(**fields: Any) -> None:
        emit({"v": 1, "id": request_id, "type": "progress", **fields})

    def line(step: str) -> Callable[[str, str], None]:
        def send(stream: str, content: str) -> None:
            emit(
                {
                    "v": 1,
                    "id": request_id,
                    "type": "output",
                    "step": step,
                    "stream": stream,
                    "text": content,
                }
            )

        return send

    def failed(step: str, result: Any) -> RibError:
        return RibError(
            "step_failed",
            text("error.step_failed"),
            {"step": step, "exit_code": result.returncode, "output": result.tail},
        )

    options = checked_options(raw_options, manifest)
    progress(steps=[{"step": step, "status": "pending"} for step in STEPS])
    progress(step="check_state", status="started")
    git = _git_state(tools, folder)
    reason = _block_reason(git, without_git)
    if reason is not None:
        progress(step="check_state", status="failed")
        raise _blocked(reason)
    root = folder.resolve()
    created: list[Path] = []
    made: list[Path] = []
    branch: str | None = None
    previous: str | None = git["branch"] if git["is_repo"] else None
    saved: bytes | None = None  # the manifest as it was, once it has been replaced
    step = "check_state"
    try:
        with plan_addition(template_dir, folder, manifest, options) as plan:
            if not plan.add:
                raise _blocked("nothing_to_add")
            answers = dict(plan.answers)
            progress(step="check_state", status="done")

            if git["is_repo"]:
                step = "create_branch"
                progress(step=step, status="started")
                branch = _free_branch(tools, folder)
                if branch is None:
                    raise _blocked("branch_taken")
                _drop_merged(tools, folder, branch)
                argv = ["git", "switch", "-c", branch]
                line(step)("stdout", "$ " + " ".join(argv))
                switched = tools.run(argv, cwd=folder, on_line=line(step), timeout=60)
                if not switched.ok:
                    branch = None
                    raise failed(step, switched)
                progress(step=step, status="done")
            else:
                progress(step="create_branch", status="skipped")

            step = "write_files"
            progress(step=step, status="started")
            added: list[str] = []
            skipped = list(plan.skip)
            for relative in plan.add:
                reason = _in_the_way(root, relative)
                if reason is not None:  # something appeared since the preview
                    skipped.append({"path": relative, "reason": reason})
                    continue
                target = root / relative
                _make_folders(target.parent, made)
                with target.open("xb") as handle:
                    created.append(target)
                    handle.write((plan.source / relative).read_bytes())
                added.append(relative)
                line(step)("stdout", f"Added {relative}")
            progress(step=step, status="done")

            step = "write_manifest"
            progress(step=step, status="started")
            data = copy.deepcopy(dict(manifest))
            template_options = data["options"].setdefault("template_options", {})
            for name in options:
                template_options[name] = True
            for relative in added:
                data["files"][relative] = plan.digests[relative]
            before = (root / MANIFEST_PATH).read_bytes()
            _replace_manifest(root, data)
            saved = before
            line(step)("stdout", "Updated .rib/manifest.json")
            progress(step=step, status="done")
    except RibError as error:
        _undo(tools, folder, created, made, branch, previous, saved, error)
        progress(step=step, status="failed")
        raise
    except Exception as error:  # noqa: BLE001 - never leak details of the unexpected
        complete = _roll_back(tools, folder, created, made, branch, previous, saved)
        progress(step=step, status="failed")
        raise RibError(
            "step_failed",
            text("error.step_failed"),
            {"step": step, "reason": type(error).__name__, "rolled_back": complete},
        ) from None

    checks: list[dict[str, Any]] = []
    if run_checks:
        progress(step="run_checks", status="started")
        for name, argv, sub in planned_checks(answers):
            argv = expand_check(argv, root / sub if sub else root)
            line("run_checks")("stdout", "$ " + " ".join(argv))
            try:
                outcome = tools.run(
                    argv,
                    cwd=root / sub if sub else root,
                    on_line=line("run_checks"),
                    timeout=CHECK_TIMEOUT,
                )
                passed = outcome.ok
            except Exception:  # noqa: BLE001 - a missing program is a failed check
                passed = False
            checks.append({"name": name, "ok": passed})
        progress(step="run_checks", status="done")
    else:
        progress(step="run_checks", status="skipped")
    return {
        "branch": branch,
        "previous_branch": previous,
        "added": added,
        "skipped": skipped,
        "checks": checks,
    }


def _undo(
    tools: Tools,
    folder: Path,
    created: list[Path],
    made: list[Path],
    branch: str | None,
    previous: str | None,
    manifest_backup: bytes | None,
    error: RibError,
    replaced: Mapping[Path, bytes] | None = None,
) -> None:
    """Take back this request's changes after `error`, and say in the error whether that
    worked (`details.rolled_back`) when something had been changed."""
    if not (created or made or branch or manifest_backup is not None or replaced):
        return
    complete = _roll_back(
        tools, folder, created, made, branch, previous, manifest_backup, replaced
    )
    error.details["rolled_back"] = complete


# --- taking over template files (docs/contract.md, section 5.9) ------------------------

PACKAGE_FILE = "package.json"


@dataclass
class UpdatePlan:
    source: Path  # the project as the template makes it today
    digests: dict[str, str]  # of every file there
    base: dict[str, str]  # the digests the manifest recorded
    update: list[dict[str, str]]  # {path, action}: `replace` or `create`
    skip: list[dict[str, str]]  # {path, state, reason}: left alone
    by_hand: list[str]  # never taken over
    answers: dict[str, Any]


_SKIP_REASONS = {
    YOURS: "changed_by_you",
    BOTH_CHANGED: "both_changed",
    DELETED_BY_YOU: "deleted_by_you",
    REMOVED_IN_TEMPLATE: "removed_in_template",
}


@contextmanager
def plan_update(
    template_dir: Path, folder: Path, manifest: Mapping[str, Any]
) -> Iterator[UpdatePlan]:
    """Sort every file of the project and the template into: take over (`replace` where
    only the template changed, `create` where the template brings a file and the way is
    free), leave alone (`skip`) and never take over (`by_hand`). The rendered folder
    lives until the block ends."""
    if template_revision(template_dir) == "none":
        raise _not_possible("template_missing")
    answers, folders = _answers(manifest)
    root = folder.resolve()
    base: dict[str, str] = {}
    listed = manifest.get("files")
    for raw, digest in (listed if isinstance(listed, dict) else {}).items():
        relative = _relative(raw)
        if relative is not None and isinstance(digest, str):
            base[relative] = digest
    with tempfile.TemporaryDirectory(prefix="rib-update-") as scratch:
        target = Path(scratch) / "project"
        _render(template_dir, target, answers, folders)
        new = project_files(target)
        update: list[dict[str, str]] = []
        skip: list[dict[str, str]] = []
        by_hand: list[str] = []
        for relative in sorted(set(base) | set(new)):
            if relative in HAND_ONLY:
                by_hand.append(relative)
                continue
            mine = _digest(root, relative)
            if mine is _UNREADABLE:
                by_hand.append(relative)
                continue
            state = _state(base.get(relative), mine, new.get(relative))
            if state is None or state == SAME:
                continue
            if state == TEMPLATE_NEWER:
                update.append({"path": relative, "action": "replace"})
            elif state == NEW_IN_TEMPLATE:
                reason = _in_the_way(root, relative)
                if reason is None:
                    update.append({"path": relative, "action": "create"})
                else:
                    skip.append({"path": relative, "state": state, "reason": reason})
            else:
                skip.append(
                    {"path": relative, "state": state, "reason": _SKIP_REASONS[state]}
                )
        yield UpdatePlan(target, new, base, update, skip, by_hand, answers)


def update_available(
    template_dir: Path, folder: Path, manifest: Mapping[str, Any]
) -> bool:
    """Is there a file Rib could take over (docs/contract.md, section 5.7)? Where the
    comparison is not possible, there is nothing to offer."""
    try:
        with plan_update(template_dir, folder, manifest) as plan:
            return bool(plan.update)
    except RibError:
        return False


def _invalid_files(reason: str, **details: Any) -> RibError:
    return RibError(
        "invalid_request",
        text("error.invalid_request"),
        {"reason": reason, "field": "files", **details},
    )


def checked_files(raw: Any, plan: UpdatePlan) -> list[dict[str, str]]:
    """The entries of `plan.update` that were asked for: all of them without a list,
    otherwise exactly the listed ones. Anything that is not an entry of the plan (an
    unknown path, a path with `..`, a file that is left alone, a double) is an
    invalid request and nothing is written."""
    if raw is None:
        return list(plan.update)
    if not isinstance(raw, list) or not raw:
        raise _invalid_files("files must be a list of paths")
    by_path = {item["path"]: item for item in plan.update}
    chosen: list[str] = []
    for item in raw:
        if not isinstance(item, str) or item not in by_path or item in chosen:
            raise _invalid_files(
                "files must be paths that can be taken over, each once",
                path=item if isinstance(item, str) else None,
            )
        chosen.append(item)
    return [by_path[path] for path in sorted(chosen)]


def _needs_install(selection: Sequence[Mapping[str, str]]) -> bool:
    return any(PurePosixPath(item["path"]).name == PACKAGE_FILE for item in selection)


def _waits_for_install(
    argv: Sequence[str], sub: str, selection: Sequence[Mapping[str, str]]
) -> bool:
    """An npm check in a folder whose `package.json` is taken over cannot run yet."""
    package = f"{sub}/{PACKAGE_FILE}".lstrip("/")
    # On Windows argv[0] is the full path of npm.cmd (see tools.program).
    return PureWindowsPath(argv[0]).stem.lower() == "npm" and any(
        item["path"] == package for item in selection
    )


def update_preview(
    tools: Tools,
    template_dir: Path,
    folder: Path,
    manifest: Mapping[str, Any],
    raw_files: Any,
) -> dict[str, Any]:
    """The answer to `project_update_preview`. Nothing is written."""
    git = _git_state(tools, folder)
    with plan_update(template_dir, folder, manifest) as plan:
        selection = checked_files(raw_files, plan)
        needs_install = _needs_install(selection)
        checks = [
            name
            for name, argv, sub in planned_checks(plan.answers)
            if not _waits_for_install(argv, sub, selection)
        ]
        result: dict[str, Any] = {
            "update": selection,
            "skip": list(plan.skip),
            "by_hand": list(plan.by_hand),
            "git": git,
            "blocked": None,
            "branch": None,
            "checks": checks,
            "needs_install": needs_install,
        }
    reason = _block_reason(git, False)
    if reason is None and not selection:
        reason = "nothing_to_update"
    if reason is None:
        result["branch"] = _free_branch(tools, folder)
        if result["branch"] is None:
            reason = "branch_taken"
    result["blocked"] = reason
    return result


def update_from_template(
    tools: Tools,
    template_dir: Path,
    folder: Path,
    manifest: Mapping[str, Any],
    raw_files: Any,
    *,
    run_checks: bool,
    emit: Emit,
    request_id: Any,
) -> dict[str, Any]:
    """The answer to `update_from_template`. Replaces files the project still holds as
    Rib wrote them and creates files that are new in the template, on a new branch of
    its own, and records them in the manifest. Rolls everything back if writing fails.
    Commits and pushes stay with the user."""

    def progress(**fields: Any) -> None:
        emit({"v": 1, "id": request_id, "type": "progress", **fields})

    def line(step: str) -> Callable[[str, str], None]:
        def send(stream: str, content: str) -> None:
            emit(
                {
                    "v": 1,
                    "id": request_id,
                    "type": "output",
                    "step": step,
                    "stream": stream,
                    "text": content,
                }
            )

        return send

    progress(steps=[{"step": step, "status": "pending"} for step in STEPS])
    progress(step="check_state", status="started")
    git = _git_state(tools, folder)
    reason = _block_reason(git, False)
    if reason is not None:
        progress(step="check_state", status="failed")
        raise _blocked(reason)
    root = folder.resolve()
    created: list[Path] = []
    made: list[Path] = []
    replaced: dict[Path, bytes] = {}
    branch: str | None = None
    previous: str | None = git["branch"]
    saved: bytes | None = None
    step = "check_state"
    try:
        with plan_update(template_dir, folder, manifest) as plan:
            selection = checked_files(raw_files, plan)
            if not selection:
                raise _blocked("nothing_to_update")
            answers = dict(plan.answers)
            needs_install = _needs_install(selection)
            progress(step="check_state", status="done")

            step = "create_branch"
            progress(step=step, status="started")
            branch = _free_branch(tools, folder)
            if branch is None:
                raise _blocked("branch_taken")
            _drop_merged(tools, folder, branch)
            argv = ["git", "switch", "-c", branch]
            line(step)("stdout", "$ " + " ".join(argv))
            switched = tools.run(argv, cwd=folder, on_line=line(step), timeout=60)
            if not switched.ok:
                branch = None
                raise RibError(
                    "step_failed",
                    text("error.step_failed"),
                    {
                        "step": step,
                        "exit_code": switched.returncode,
                        "output": switched.tail,
                    },
                )
            progress(step=step, status="done")

            step = "write_files"
            progress(step=step, status="started")
            done: list[dict[str, str]] = []
            for item in selection:
                relative = item["path"]
                target = root / relative
                if item["action"] == "replace":
                    # still as Rib wrote it? Something may have changed since the preview.
                    if _digest(root, relative) != plan.base.get(relative):
                        raise RibError(
                            "file_changed",
                            text("error.file_changed"),
                            {"path": relative},
                        )
                    replaced[target] = target.read_bytes()
                    _write_replacing(target, (plan.source / relative).read_bytes())
                    line(step)("stdout", f"Replaced {relative}")
                else:
                    if _in_the_way(root, relative) is not None:
                        raise RibError(
                            "file_changed",
                            text("error.file_changed"),
                            {"path": relative},
                        )
                    _make_folders(target.parent, made)
                    with target.open("xb") as handle:
                        created.append(target)
                        handle.write((plan.source / relative).read_bytes())
                    line(step)("stdout", f"Added {relative}")
                done.append(item)
            hooks.make_executable(root)
            progress(step=step, status="done")

            step = "write_manifest"
            progress(step=step, status="started")
            data = copy.deepcopy(dict(manifest))
            for item in done:
                data["files"][item["path"]] = plan.digests[item["path"]]
            taken = {item["path"] for item in done}
            pending = any(item["path"] not in taken for item in plan.update) or any(
                entry["state"] == NEW_IN_TEMPLATE for entry in plan.skip
            )
            revision_updated = not pending
            if revision_updated:
                data["template_revision"] = template_revision(template_dir)
                data["rib_version"] = rib_version()
            before = (root / MANIFEST_PATH).read_bytes()
            _replace_manifest(root, data)
            saved = before
            line(step)("stdout", "Updated .rib/manifest.json")
            progress(step=step, status="done")
            skipped = [
                {"path": entry["path"], "reason": entry["reason"]}
                for entry in plan.skip
            ]
    except RibError as error:
        _undo(tools, folder, created, made, branch, previous, saved, error, replaced)
        progress(step=step, status="failed")
        raise
    except Exception as error:  # noqa: BLE001 - never leak details of the unexpected
        complete = _roll_back(
            tools, folder, created, made, branch, previous, saved, replaced
        )
        progress(step=step, status="failed")
        raise RibError(
            "step_failed",
            text("error.step_failed"),
            {"step": step, "reason": type(error).__name__, "rolled_back": complete},
        ) from None

    checks: list[dict[str, Any]] = []
    if run_checks:
        progress(step="run_checks", status="started")
        for name, argv, sub in planned_checks(answers):
            if _waits_for_install(argv, sub, selection):
                checks.append({"name": name, "skipped": "needs_install"})
                continue
            argv = expand_check(argv, root / sub if sub else root)
            line("run_checks")("stdout", "$ " + " ".join(argv))
            try:
                outcome = tools.run(
                    argv,
                    cwd=root / sub if sub else root,
                    on_line=line("run_checks"),
                    timeout=CHECK_TIMEOUT,
                )
                passed = outcome.ok
            except Exception:  # noqa: BLE001 - a missing program is a failed check
                passed = False
            checks.append({"name": name, "ok": passed})
        progress(step="run_checks", status="done")
    else:
        progress(step="run_checks", status="skipped")
    return {
        "branch": branch,
        "previous_branch": previous,
        "replaced": [item["path"] for item in done if item["action"] == "replace"],
        "created": [item["path"] for item in done if item["action"] == "create"],
        "skipped": skipped,
        "checks": checks,
        "needs_install": needs_install,
        "revision_updated": revision_updated,
    }
