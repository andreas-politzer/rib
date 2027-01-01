"""Proposing a commit, push, merge, pull request, GitHub repository or Docker Hub upload
from a chat (docs/contract.md, sections 3.7 to 3.9).

Only with a card: the proposal is shown in the chat and runs on the user's click. A
commit never pushes, and neither does a merge. What the model gets back holds names of files and branches, never
file contents or an address; the card alone also gets the commit subjects and where a
push goes.
"""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
from typing import Any

from . import docker_publish, merge, publish, pullrequest
from .engine import Engine
from .errors import RibError
from .names import hub_reference
from .projects import read_project_manifest
from .settings import load_settings

MAX_SUBJECTS = 20
_PUSH = ("branch", "ahead", "dirty", "is_default_branch", "removes_remote_branches")


def preview_commit(engine: Engine, path: str) -> dict[str, Any]:
    folder = engine.listed_folder(path)
    preview = publish.commit_preview(engine.tools, folder)
    return {
        "ok": True,
        "branch": preview["branch"],
        "blocked": preview["blocked"],
        "files": [_file(item) for item in preview["changes"] if not item["suspicious"]],
        # Names that look like keys or credentials never go into a commit from a chat.
        "held_back": [i["path"] for i in preview["changes"] if i["suspicious"]],
        "left_out": preview["left_out"],
        "suggested_message": preview["suggested_message"],
    }


def propose_commit(
    engine: Engine, path: str, name: str, message: str
) -> dict[str, Any]:
    message = publish._checked_message(message)
    shown = preview_commit(engine, path)
    if shown["blocked"] is None and not shown["files"]:
        shown["blocked"] = "nothing_to_commit"
    if shown["blocked"] is not None:
        return {**shown, "proposed": False}
    files = [item["path"] for item in shown["files"]]
    proposal_id = engine.proposals.save(
        path,
        name,
        {"message": message, "files": files},
        kind="commit",
        preview={
            key: shown[key] for key in ("branch", "files", "held_back", "left_out")
        },
        fingerprint=commit_fingerprint(engine, path, files),
    )
    return {**shown, "proposed": True, "proposal_id": proposal_id}


def propose_push(engine: Engine, path: str, name: str) -> dict[str, Any]:
    folder = engine.listed_folder(path)
    preview = publish.push_preview(engine.tools, folder)
    shown = {"ok": True, "blocked": preview["blocked"]}
    shown |= {key: preview[key] for key in _PUSH}
    if preview["blocked"] is not None:
        return {**shown, "proposed": False}
    first = publish._main_to_send_first(engine.tools, folder, preview["branch"])
    proposal_id = engine.proposals.save(
        path,
        name,
        {"branch": preview["branch"]},
        kind="push",
        preview={
            **{key: preview[key] for key in _PUSH},
            "target": preview["github_url"],
            "first": first,
            "commits": _subjects(
                engine,
                folder,
                [f"refs/remotes/origin/{preview['branch']}..HEAD"],
                ["HEAD", "--not", "--remotes=origin"],
            ),
        },
        fingerprint=push_fingerprint(engine, path),
    )
    return {**shown, "proposed": True, "proposal_id": proposal_id}


def propose_merge(engine: Engine, path: str, name: str) -> dict[str, Any]:
    folder = engine.listed_folder(path)
    preview = merge.merge_preview(engine.tools, folder)
    shown = {"ok": True, **preview}
    if preview["blocked"] is not None:
        return {**shown, "proposed": False}
    branch, target = preview["branch"], preview["target"]
    proposal_id = engine.proposals.save(
        path,
        name,
        {"branch": branch},
        kind="merge",
        preview={
            **{k: preview[k] for k in ("branch", "target", "has_remote")},
            "count": preview["commits"],
            "removes_branches": preview["removes_branches"],
            "commits": _subjects(engine, folder, [f"refs/heads/{target}..HEAD"]),
        },
        fingerprint=merge_fingerprint(engine, path),
    )
    return {**shown, "proposed": True, "proposal_id": proposal_id}


def propose_pull_request(
    engine: Engine,
    path: str,
    name: str,
    title: str | None = None,
    body: str = "",
    draft: bool = False,
) -> dict[str, Any]:
    body = pullrequest._checked_body(body)
    if title is not None:
        title = pullrequest._checked_title(title)
    folder = engine.listed_folder(path)
    preview = pullrequest.pr_preview(engine.tools, folder)
    shown = {"ok": True} | {k: preview[k] for k in ("branch", "base", "blocked")}
    if preview["blocked"] is not None:
        return {**shown, "proposed": False}
    # The suggestion is a commit subject: the card shows it, the model does not get it.
    title = title or pullrequest._checked_title(preview["title"])
    revisions = [f"refs/remotes/origin/{preview['base']}..HEAD"]
    proposal_id = engine.proposals.save(
        path,
        name,
        {"title": title, "body": body, "draft": draft},
        kind="pull_request",
        preview={
            "branch": preview["branch"],
            "base": preview["base"],
            "target": publish.push_preview(engine.tools, folder)["github_url"],
            "commits": _subjects(engine, folder, revisions) if preview["base"] else [],
        },
        fingerprint=pull_request_fingerprint(engine, path),
    )
    return {**shown, "proposed": True, "proposal_id": proposal_id}


def propose_github_repo(
    engine: Engine,
    path: str,
    name: str,
    repo_name: str | None = None,
    visibility: str = "private",
    description: str | None = None,
) -> dict[str, Any]:
    folder, manifest = github_project(engine, path)
    preview = publish.github_preview(engine.tools, folder, manifest)
    shown = {
        "ok": True,
        "blocked": preview["blocked"],
        "repo_name": repo_name or preview["repo_name"],
        "visibility": visibility,
        "has_commits": preview["has_commits"],
        "has_license": preview["has_license"],
    }
    # The stored description is not for the model; the card shows it.
    changes = {
        "repo_name": shown["repo_name"],
        "visibility": visibility,
        "description": preview["description"] if description is None else description,
    }
    publish._checked_repo(changes | {"confirm_public": True})
    if preview["blocked"] is not None:
        return {**shown, "proposed": False}
    proposal_id = engine.proposals.save(
        path,
        name,
        changes,
        kind="github",
        preview={key: preview[key] for key in ("has_commits", "has_license")},
        fingerprint=github_fingerprint(engine, path),
    )
    return {**shown, "proposed": True, "proposal_id": proposal_id}


def github_project(engine: Engine, path: str) -> tuple[Path, Any]:
    folder = engine.listed_folder(path)
    return folder, read_project_manifest(folder)[1]


def docker_project(engine: Engine, path: str) -> tuple[Path, Any, Any]:
    """The folder, manifest and environment of a Docker Hub upload."""
    engine.listed_folder(path)
    folder, manifest = engine.project_book().readable(path)
    return folder, manifest, engine.env_factory(load_settings(engine.settings_path))


def propose_docker_push(engine: Engine, path: str, name: str) -> dict[str, Any]:
    folder, manifest, env = docker_project(engine, path)
    preview = docker_publish.docker_preview(folder, manifest, env)
    blocked = preview["blocked"]
    if blocked is None and not preview["hub_signed_in"]:
        blocked = "hub_not_signed_in"
    if blocked is None and not preview["hub_user"]:
        blocked = "hub_user_unknown"
    if blocked is None and _git(engine, folder, "rev-parse", "HEAD") is None:
        blocked = "no_commits"
    images = [item["image"] for item in preview["images"]]
    # The Docker Hub name is a user name: it goes to the card, not to the model.
    shown = {
        "ok": True,
        "blocked": blocked,
        "images": images,
        "missing": preview["missing"],
    }
    if blocked is not None:
        return {**shown, "proposed": False}
    proposal_id = engine.proposals.save(
        path,
        name,
        {"hub_user": preview["hub_user"]},
        kind="docker",
        preview={
            "images": [hub_reference(preview["hub_user"], image) for image in images],
            "dirty": bool(_git(engine, folder, "status", "--porcelain")),
        },
        fingerprint=docker_fingerprint(engine, path),
    )
    return {**shown, "proposed": True, "proposal_id": proposal_id}


def github_fingerprint(engine: Engine, path: str) -> str:
    folder, manifest = github_project(engine, path)
    preview = publish.github_preview(engine.tools, folder, manifest)
    return _digest(
        {
            "head": _git(engine, folder, "rev-parse", "HEAD"),
            "blocked": preview["blocked"],
            "has_license": preview["has_license"],
        }
    )


def docker_fingerprint(engine: Engine, path: str) -> str:
    """Bound to the commit, to every uncommitted change and to the images' names."""
    folder, manifest, env = docker_project(engine, path)
    preview = docker_publish.docker_preview(folder, manifest, env)
    status = _git(engine, folder, "status", "--porcelain", "-uall", "-z") or ""
    changed = [e[3:] for e in status.split("\0") if len(e) > 3 and e[2] == " "]
    return _digest(
        {
            "head": _git(engine, folder, "rev-parse", "HEAD"),
            "status": status,
            "files": {name: _content(folder / name) for name in changed},
            "images": preview["images"],
            "hub_user": preview["hub_user"],
        }
    )


def merge_fingerprint(engine: Engine, path: str) -> str:
    """Bound to both branches as they are now and to what the merge would remove."""
    folder = Path(path)
    state = dict(merge.merge_preview(engine.tools, folder))
    state["head"] = _git(engine, folder, "rev-parse", "HEAD")
    state["tip"] = _git(engine, folder, "rev-parse", f"refs/heads/{state['target']}")
    return _digest(state)


def pull_request_fingerprint(engine: Engine, path: str) -> str:
    """Bound to the pushed state of the branch, the remote and the target branch."""
    preview = pullrequest.pr_preview(engine.tools, Path(path))
    return _digest(
        {
            "push": push_fingerprint(engine, path),
            "base": preview["base"],
            "blocked": preview["blocked"],
        }
    )


def commit_fingerprint(engine: Engine, path: str, files: list[str]) -> str:
    """Bound to the commit it builds on and to what the chosen files hold now."""
    folder = Path(path)
    return _digest(
        {
            "head": _git(engine, folder, "rev-parse", "HEAD"),
            "branch": _git(engine, folder, "symbolic-ref", "-q", "HEAD"),
            "files": {name: _content(folder / name) for name in files},
        }
    )


def push_fingerprint(engine: Engine, path: str) -> str:
    """Bound to the commit, the branch, the remote and all that a push would do."""
    folder = Path(path)
    preview = publish.push_preview(engine.tools, folder)
    state = {
        key: preview[key] for key in (*_PUSH, "upstream", "blocked") if key != "dirty"
    }
    state["head"] = _git(engine, folder, "rev-parse", "HEAD")
    state["remote"] = _git(engine, folder, "remote", "get-url", "--push", "origin")
    return _digest(state)


def _file(item: dict[str, Any]) -> dict[str, str]:
    return {"path": item["path"], "state": item["state"]}


def _subjects(engine: Engine, folder: Path, *ranges: list[str]) -> list[str]:
    """Commit subjects of the first of the ranges that git can read."""
    for revisions in ranges:
        found = engine.tools.capture(
            [
                "git",
                "--no-optional-locks",
                "log",
                "--format=%s",
                f"-n{MAX_SUBJECTS}",
                *revisions,
            ],
            cwd=folder,
        )
        if found.returncode == 0:
            return found.stdout.splitlines()
    return []


def _git(engine: Engine, folder: Path, *args: str) -> str | None:
    done = engine.tools.capture(["git", "--no-optional-locks", *args], cwd=folder)
    return done.stdout.strip() if done.returncode == 0 else None


def _content(file: Path) -> str:
    try:
        if file.is_symlink():
            return "link " + os.readlink(file)
        digest = hashlib.sha256()
        with file.open("rb") as handle:
            while block := handle.read(1 << 20):
                digest.update(block)
        return f"{file.stat().st_mode & 0o111} {digest.hexdigest()}"
    except FileNotFoundError:
        return "gone"
    except IsADirectoryError:
        return "folder"
    except OSError:
        raise RibError("project_changed", "A file cannot be read.") from None


def _digest(state: dict[str, Any]) -> str:
    text = json.dumps(state, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(text.encode("utf-8", "surrogatepass")).hexdigest()
