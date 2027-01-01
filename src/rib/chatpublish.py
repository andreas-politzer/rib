"""Proposing a commit or a push from a chat (docs/contract.md, section 3.7).

Only with a card: the proposal is shown in the chat and runs on the user's click. A
commit never pushes. What the model gets back holds names of files and branches, never
file contents or an address; the card alone also gets the commit subjects and where a
push goes.
"""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
from typing import Any

from . import publish
from .engine import Engine
from .errors import RibError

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
            "commits": _subjects(engine, folder, preview["branch"]),
        },
        fingerprint=push_fingerprint(engine, path),
    )
    return {**shown, "proposed": True, "proposal_id": proposal_id}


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


def _subjects(engine: Engine, folder: Path, branch: str) -> list[str]:
    for revisions in (
        [f"refs/remotes/origin/{branch}..HEAD"],
        ["HEAD", "--not", "--remotes=origin"],
    ):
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
    except OSError:
        raise RibError("project_changed", "A file cannot be read.") from None


def _digest(state: dict[str, Any]) -> str:
    text = json.dumps(state, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(text.encode("utf-8", "surrogatepass")).hexdigest()
