"""The overview of a project's branches and the two small actions it needs
(docs/contract.md, 5.24). Which buttons a row gets is decided here, so the app only
shows them."""

from pathlib import Path
from typing import Any

from rib.branches import contains, is_own
from rib.merge import _local_branch, _target
from rib.publish import (
    _basics,
    _blocked,
    _git,
    _step_failed,
    _unfinished_operation,
    _unpushed,
    github_url,
)
from rib.tools import Tools

MAX_BRANCHES = 30
SHOWN_COMMITS = 3


def _commits(tools: Tools, folder: Path, *revisions: str) -> list[dict[str, str]]:
    listed = _git(
        tools,
        folder,
        "log",
        f"-{SHOWN_COMMITS}",
        "--format=%cI%x09%s",
        *revisions,
        "--",
    )
    found = []
    for line in listed.stdout.splitlines() if listed.returncode == 0 else []:
        date, _, subject = line.partition("\t")
        found.append({"date": date, "subject": subject})
    return found


def _count(tools: Tools, folder: Path, revisions: str) -> int:
    done = _git(tools, folder, "rev-list", "--count", revisions, "--")
    text = done.stdout.strip()
    return int(text) if done.returncode == 0 and text.isdigit() else 0


def list_branches(tools: Tools, folder: Path) -> dict[str, Any]:
    """The answer to `list_branches`. Nothing is written, nothing is fetched."""
    base = _basics(tools, folder)
    result: dict[str, Any] = {
        "current": base["branch"],
        "detached": base["detached"],
        "main": None,
        "dirty": False,
        "has_remote": False,
        "github_url": None,
        "branches": [],
        "more": 0,
        "blocked": None,
    }
    if not base["is_repo"]:
        result["blocked"] = "not_a_repo"
        return result
    refs = _git(
        tools,
        folder,
        "for-each-ref",
        "--format=%(refname)%09%(objectname)",
        "refs/heads/",
    )
    changes = _git(tools, folder, "status", "--porcelain")
    if refs.returncode != 0 or changes.returncode != 0:
        result["blocked"] = "git_unreadable"
        return result
    tips = {}
    for line in refs.stdout.splitlines():
        ref, _, commit = line.partition("\t")
        tips[ref.removeprefix("refs/heads/")] = commit
    remote = _git(tools, folder, "remote", "get-url", "origin")
    result["has_remote"] = remote.returncode == 0
    if result["has_remote"]:
        result["github_url"] = github_url(remote.stdout.strip())
    dirty = result["dirty"] = bool(changes.stdout.strip())
    main = result["main"] = _target(tools, folder)
    current = base["branch"]
    free = not dirty and not _unfinished_operation(tools, folder)

    names = sorted(tips, key=lambda name: (name != main, name != current, name))
    result["more"] = max(0, len(names) - MAX_BRANCHES)
    names = names[:MAX_BRANCHES]
    for name in names:
        ref = f"refs/heads/{name}"
        row: dict[str, Any] = {
            "name": name,
            "current": name == current,
            "is_main": name == main,
            "by_rib": is_own(name),
            "state": "main",
            "inside": None,
            "ahead": 0,
            "uncommitted": name == current and dirty,
            "unpushed": None,
            "actions": [],
        }
        if result["has_remote"]:
            row["unpushed"] = _unpushed(tools, folder, name, ref)
        if name == main:
            row["commits"] = _commits(tools, folder, ref)
        elif main is None:
            row["state"] = "no_main"
            row["commits"] = _commits(tools, folder, ref)
        else:
            span = f"refs/heads/{main}..{ref}"
            row["ahead"] = _count(tools, folder, span)
            row["commits"] = _commits(tools, folder, span)
            holder = next(
                (
                    other
                    for other, tip in tips.items()
                    if other not in (name, main)
                    and tip != tips[name]
                    and contains(tools, folder, tips[name], tip)
                ),
                None,
            )
            remote_main = f"refs/remotes/origin/{main}"
            known = _git(tools, folder, "show-ref", "--verify", "--quiet", remote_main)
            if row["ahead"] == 0:
                row["state"] = "merged"
            elif holder is not None:
                row["state"], row["inside"] = "inside", holder
            elif contains(tools, folder, f"refs/heads/{main}", ref) and (
                known.returncode != 0 or contains(tools, folder, remote_main, ref)
            ):
                row["state"] = "ahead"
            else:
                row["state"] = "diverged"
        row["actions"] = _actions(row, result, free)
        result["branches"].append(row)
    return result


def _actions(row: dict[str, Any], overview: dict[str, Any], free: bool) -> list[str]:
    actions = []
    if row["uncommitted"]:
        actions.append("commit")
    elif free and row["state"] == "ahead" and not overview["detached"]:
        actions.append("merge")
    if row["current"]:
        if overview["has_remote"] and row["unpushed"]:
            actions.append("push")
        if (
            row["state"] == "diverged"
            and overview["github_url"]
            and row["unpushed"] == 0
            and not row["uncommitted"]
        ):
            actions.append("pull_request")
    elif free:
        actions.append("switch")
        if row["state"] == "merged" and row["by_rib"]:
            actions.append("cleanup")
    return actions


def _checked_name(tools: Tools, folder: Path, name: Any) -> str:
    if not (folder / ".git").exists():
        raise _blocked("not_a_repo")
    if not isinstance(name, str) or not name or not _local_branch(tools, folder, name):
        raise _blocked("unknown_branch")
    return name


def switch_branch(tools: Tools, folder: Path, branch: Any) -> dict[str, Any]:
    """The answer to `switch_branch`. Only with nothing uncommitted."""
    name = _checked_name(tools, folder, branch)
    if _unfinished_operation(tools, folder):
        raise _blocked("operation_in_progress")
    changes = _git(tools, folder, "status", "--porcelain")
    if changes.returncode != 0:
        raise _blocked("git_unreadable")
    if changes.stdout.strip():
        raise _blocked("uncommitted_changes")
    done = tools.capture(["git", "switch", "--no-guess", name], cwd=folder)
    if not done.ok:
        raise _step_failed("switch", done)
    return {"branch": name}


def cleanup_branch(tools: Tools, folder: Path, branch: Any) -> dict[str, Any]:
    """The answer to `cleanup_branch`: remove one of Rib's branches that is part of
    the main branch already."""
    name = _checked_name(tools, folder, branch)
    main = _target(tools, folder)
    if not is_own(name):
        raise _blocked("not_ribs_branch")
    if main is None:
        raise _blocked("no_default_branch")
    ref = f"refs/heads/{name}"
    if not contains(tools, folder, ref, f"refs/heads/{main}"):
        raise _blocked("not_merged")
    done = tools.capture(["git", "branch", "-D", name], cwd=folder)
    if not done.ok:
        raise _step_failed("cleanup", done)
    return {"removed": name}
