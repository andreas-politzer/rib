"""Bring the commits of the current branch into the default branch, on this computer
(docs/contract.md, 5.23). Only a fast-forward: no merge commit, no conflicts, nothing
deleted, nothing pushed."""

from pathlib import Path
from typing import Any

from rib.branches import contains as _contains
from rib.branches import is_own as _is_own
from rib.branches import merged_branches
from rib.publish import (
    _basics,
    _blocked,
    _default_branch,
    _git,
    _has_remote,
    _step_failed,
    _Stream,
    _unfinished_operation,
)
from rib.tools import Tools

MERGE_STEPS = ("check_state", "merge")
_TIMEOUT = 120.0


def _local_branch(tools: Tools, folder: Path, name: str) -> bool:
    ref = f"refs/heads/{name}"
    return _git(tools, folder, "show-ref", "--verify", "--quiet", ref).returncode == 0


def _target(tools: Tools, folder: Path) -> str | None:
    """The default branch, as far as it exists here as a local branch."""
    for name in (_default_branch(tools, folder), "main", "master"):
        if name and _local_branch(tools, folder, name):
            return name
    return None


def merge_preview(tools: Tools, folder: Path) -> dict[str, Any]:
    """The answer to `project_merge_preview`. Nothing is written, nothing is fetched."""
    base = _basics(tools, folder)
    result: dict[str, Any] = {
        "branch": base["branch"],
        "detached": base["detached"],
        "target": None,
        "commits": 0,
        "has_remote": False,
        "removes_branches": [],
        "blocked": None,
    }

    def blocked(reason: str) -> dict[str, Any]:
        result["blocked"] = reason
        return result

    if not base["is_repo"]:
        return blocked("not_a_repo")
    if base["detached"]:
        return blocked("detached")
    if base["branch"] is None:
        return blocked("git_unreadable")
    result["has_remote"] = _has_remote(tools, folder)
    if _unfinished_operation(tools, folder):
        return blocked("operation_in_progress")
    target = _target(tools, folder)
    if target is None:
        return blocked("no_default_branch")
    result["target"] = target
    if base["branch"] == target:
        return blocked("default_branch")
    changes = _git(tools, folder, "status", "--porcelain")
    if changes.returncode != 0:
        return blocked("git_unreadable")
    if changes.stdout.strip():
        return blocked("uncommitted_changes")
    count = _git(tools, folder, "rev-list", "--count", f"refs/heads/{target}..HEAD")
    if count.returncode != 0 or not count.stdout.strip().isdigit():
        return blocked("git_unreadable")
    result["commits"] = int(count.stdout.strip())
    if result["commits"] == 0:
        return blocked("nothing_to_merge")
    # Both the local default branch and what is known of the one on the remote must be
    # part of this branch; otherwise someone else's commits would have to be merged.
    if not _contains(tools, folder, f"refs/heads/{target}", "HEAD"):
        return blocked("diverged")
    remote_ref = f"refs/remotes/origin/{target}"
    known = _git(tools, folder, "show-ref", "--verify", "--quiet", remote_ref)
    if known.returncode == 0 and not _contains(tools, folder, remote_ref, "HEAD"):
        return blocked("diverged")
    # What is part of the current branch now is part of the default branch afterwards.
    result["removes_branches"] = [
        name for name, _ in merged_branches(tools, folder, "HEAD") if name != target
    ]
    # The branch the project is on counts as checked out until the switch.
    own = base["branch"]
    if own not in result["removes_branches"] and _is_own(own):
        result["removes_branches"].append(own)
    return result


def merge_into_default(
    tools: Tools, folder: Path, *, emit, request_id: Any
) -> dict[str, Any]:
    """The answer to `merge_into_default`: switch to the default branch and move it
    forward to the branch the project was on. That branch stays."""
    stream = _Stream(emit, request_id, None)
    stream.steps(MERGE_STEPS)
    stream.progress(step="check_state", status="started")
    preview = merge_preview(tools, folder)
    if preview["blocked"] is not None:
        stream.progress(step="check_state", status="failed")
        raise _blocked(preview["blocked"])
    stream.progress(step="check_state", status="done")

    step = "merge"
    branch, target = preview["branch"], preview["target"]
    stream.progress(step=step, status="started")

    def git(*args: str):
        argv = ["git", *args]
        stream.line(step)("stdout", "$ " + " ".join(argv))
        return tools.run(argv, cwd=folder, on_line=stream.line(step), timeout=_TIMEOUT)

    # First move the default branch (git refuses anything but a fast-forward), then
    # switch to it: both point at the same commit, so no file in the folder changes.
    done = git("fetch", ".", f"refs/heads/{branch}:refs/heads/{target}")
    if done.ok:
        done = git("switch", target)
    if not done.ok:
        stream.progress(step=step, status="failed")
        raise _step_failed(step, done)
    # The branches are on the default branch now; only their names go. Git's own check
    # (`branch -d`) compares with the upstream, so Rib compares with the target itself.
    removed, kept = [], []
    for name, _ in merged_branches(tools, folder, f"refs/heads/{target}"):
        if name != target:
            (removed if git("branch", "-D", name).ok else kept).append(name)
    stream.progress(step=step, status="done")
    return {
        "removed_branches": removed,
        "kept_branches": kept,
        "branch": branch,
        "target": target,
        "merged": preview["commits"],
        "has_remote": preview["has_remote"],
    }
