"""A pull request for the branch of a listed project (docs/contract.md, 5.21).

Rib only proposes. The request names the title; the branch must already be pushed and
must not be the default branch, so `main` is never changed this way. Rib never shows
or keeps the raw address of the remote.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from pathlib import Path
from typing import Any

from .errors import RibError
from .messages import text
from .publish import (
    GH_TIMEOUT,
    MAX_MESSAGE_CHARS,
    Emit,
    _blocked,
    _default_branch,
    _git,
    _invalid,
    _step_failed,
    _Stream,
    push_preview,
)
from .tools import NOT_FOUND, Tools

PR_STEPS = ("check_state", "create_pr")
MAX_TITLE_CHARS = 256
_PR_URL = re.compile(r"^https://github\.com/[^/\s]+/[^/\s]+/pull/\d+$")


def pr_preview(tools: Tools, folder: Path) -> dict[str, Any]:
    """The answer to `project_pr_preview`. Nothing is written; the network is not used."""
    pushed = push_preview(tools, folder)
    base = _default_branch(tools, folder)
    result: dict[str, Any] = {
        "branch": pushed["branch"],
        "base": base,
        "title": "",
        "blocked": None,
    }
    reason = pushed["blocked"] if pushed["blocked"] != "nothing_to_push" else None
    if reason is None:
        if pushed["is_default_branch"]:
            reason = "default_branch"
        elif pushed["github_url"] is None:
            reason = "not_github"
        elif not pushed["upstream"] or pushed["ahead"] > 0:
            reason = "not_pushed"
    if reason is None:
        if base is not None:
            count = _git(tools, folder, "rev-list", "--count", f"origin/{base}..HEAD")
            if count.returncode == 0 and count.stdout.strip() == "0":
                reason = "nothing_to_compare"
        subject = _git(tools, folder, "log", "-1", "--format=%s")
        if subject.returncode == 0:
            result["title"] = subject.stdout.strip()[:MAX_TITLE_CHARS]
    if reason is None:
        signed_in = tools.capture(["gh", "auth", "status"], timeout=GH_TIMEOUT)
        if signed_in.returncode == NOT_FOUND:
            reason = "gh_missing"
        elif signed_in.returncode != 0:
            reason = "gh_not_logged_in"
    result["blocked"] = reason
    return result


def _checked_title(raw: Any) -> str:
    if (
        not isinstance(raw, str)
        or not raw.strip()
        or len(raw) > MAX_TITLE_CHARS
        or any(char in raw for char in "\0\r\n")
    ):
        raise _invalid(
            f"title must be one line with 1 to {MAX_TITLE_CHARS} characters", "title"
        )
    return raw.strip()


def _checked_body(raw: Any) -> str:
    if raw is None:
        return ""
    if not isinstance(raw, str) or len(raw) > MAX_MESSAGE_CHARS or "\0" in raw:
        raise _invalid(
            f"body must be a text with at most {MAX_MESSAGE_CHARS} characters", "body"
        )
    return raw.strip()


def create_pull_request(
    tools: Tools,
    folder: Path,
    message: Mapping[str, Any],
    *,
    emit: Emit,
    request_id: Any,
) -> dict[str, Any]:
    """The answer to `create_pull_request`: `gh pr create` for the current branch,
    against the default branch of the repository."""
    title = _checked_title(message.get("title"))
    body = _checked_body(message.get("body"))
    draft = message.get("draft", False)
    if not isinstance(draft, bool):
        raise _invalid("draft must be true or false", "draft")

    stream = _Stream(emit, request_id, None)
    stream.steps(PR_STEPS)
    stream.progress(step="check_state", status="started")
    preview = pr_preview(tools, folder)
    if preview["blocked"] is not None:
        stream.progress(step="check_state", status="failed")
        raise _blocked(preview["blocked"])
    stream.progress(step="check_state", status="done")

    step = "create_pr"
    stream.progress(step=step, status="started")
    argv = ["gh", "pr", "create", "--head", preview["branch"], "--title", title]
    argv += ["--body", body]
    if preview["base"] is not None:
        argv += ["--base", preview["base"]]
    if draft:
        argv.append("--draft")
    stream.line(step)("stdout", f"$ gh pr create --head {preview['branch']}")
    done = tools.run(argv, cwd=folder, on_line=stream.line(step), timeout=GH_TIMEOUT)
    if not done.ok:
        stream.progress(step=step, status="failed")
        if any("already exists" in line.lower() for line in done.tail):
            raise RibError("pr_exists", text("error.pr_exists"), {"step": step})
        raise _step_failed(step, done)
    stream.progress(step=step, status="done")
    url = next(
        (line.strip() for line in reversed(done.tail) if _PR_URL.match(line.strip())),
        None,
    )
    return {"url": url, "branch": preview["branch"], "base": preview["base"]}
