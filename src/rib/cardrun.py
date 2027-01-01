"""Carrying out what the user confirmed on a card (`rib card-run <id>`).

A process of its own: it goes on when the chat application closes the MCP server.
Only a claimed proposal is run, and only if the project is still as it was shown.
"""

from __future__ import annotations

import os
import re
import sys
from pathlib import Path
from typing import Any

from . import (
    chatcheck,
    chatcreate,
    chatpublish,
    chatretrofit,
    docker_publish,
    merge,
    publish,
    pullrequest,
)
from .engine import Engine
from .errors import RibError
from .render import render_fingerprint

# Of an error, only what names no path and holds no program output.
_ERROR_DETAILS = ("reason", "step", "rolled_back")
# What a card shows of a failed check.
MAX_LINES, MAX_LINE = 20, 300
_ANSI = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]")


def command(proposal_id: str, frozen: bool | None = None) -> list[str]:
    if frozen is None:
        frozen = bool(getattr(sys, "frozen", False))
    head = [sys.executable] if frozen else [sys.executable, "-m", "rib"]
    return [*head, "card-run", proposal_id]


def spawn(engine: Engine, proposal_id: str) -> None:
    """Start the run, detached from this process. Marks it failed if that fails."""
    if getattr(sys, "frozen", False):
        # The child is a program of its own, not a part of this bundled one.
        os.environ["PYINSTALLER_RESET_ENVIRONMENT"] = "1"
    if not engine.tools.start(command(proposal_id), cwd=Path.home()):
        engine.proposals.finish(proposal_id, "failed", {"code": "not_started"})


def run(engine: Engine, proposal_id: str) -> int:
    with engine.proposals.running(proposal_id) as record:
        if record is None:
            return 1
        status, result = _carry_out(engine, record)
        engine.proposals.finish(proposal_id, status, result)
    return 0 if status == "done" else 1


def _carry_out(engine: Engine, record: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    kind = record.get("kind", "retrofit")
    try:
        if kind == "retrofit":
            return "done", _retrofit(engine, record)
        if kind == "commit":
            return "done", _commit(engine, record)
        if kind == "push":
            return "done", _push(engine, record)
        if kind == "merge":
            return "done", _merge(engine, record)
        if kind == "pull_request":
            return "done", _pull_request(engine, record)
        if kind == "github":
            return "done", _github(engine, record)
        if kind == "docker":
            return "done", _docker(engine, record)
        if kind == "project":
            return _project(engine, record)
        if kind == "check":
            return "done", _check(engine, record)
        return "failed", {"code": "internal_error"}
    except RibError as error:
        safe = {k: error.details[k] for k in _ERROR_DETAILS if k in error.details}
        return "failed", {"code": error.code, **safe}
    except Exception as error:  # noqa: BLE001 - never leak details of the unexpected
        return "failed", {"code": "internal_error", "reason": type(error).__name__}


def _same(record: dict[str, Any], now: str) -> None:
    if record.get("fingerprint") != now:
        raise RibError("project_changed", "The project changed since the preview.")


def _retrofit(engine: Engine, record: dict[str, Any]) -> dict[str, Any]:
    path, changes = record["path"], record["changes"]

    def unchanged() -> None:
        shown = chatretrofit.preview(engine, path, changes)
        _same(
            record,
            chatretrofit.fingerprint(engine, path, shown) if shown["ok"] else "",
        )

    done = engine.run_retrofit(
        path,
        changes,
        run_checks=True,
        emit=_quiet,
        request_id="card",
        before=unchanged,
    )
    return {
        "branch": done["branch"],
        "by_hand": len(done["by_hand"]),
        "checks": [
            {key: check[key] for key in ("name", "ok", "skipped") if key in check}
            for check in done["checks"]
        ],
    }


def _commit(engine: Engine, record: dict[str, Any]) -> dict[str, Any]:
    path, files = record["path"], record["changes"]["files"]
    with engine.project_lock(path):
        folder = engine.listed_folder(path)
        _same(record, chatpublish.commit_fingerprint(engine, path, files))
        done = publish.commit_project(
            engine.tools,
            folder,
            files,
            record["changes"]["message"],
            emit=_quiet,
            request_id="card",
        )
    return {
        "branch": done["branch"],
        "commit": done["commit"],
        "files": len(done["committed"]),
    }


def _push(engine: Engine, record: dict[str, Any]) -> dict[str, Any]:
    path = record["path"]
    with engine.project_lock(path):
        folder = engine.listed_folder(path)
        _same(record, chatpublish.push_fingerprint(engine, path))
        done = publish.push_project(
            engine.tools, folder, emit=_quiet, request_id="card"
        )
    return {
        "branch": done["branch"],
        "pushed": done["pushed"],
        "removed": done["removed_remote_branches"],
    }


def _merge(engine: Engine, record: dict[str, Any]) -> dict[str, Any]:
    path = record["path"]
    with engine.project_lock(path):
        folder = engine.listed_folder(path)
        _same(record, chatpublish.merge_fingerprint(engine, path))
        done = merge.merge_into_default(
            engine.tools,
            folder,
            record["changes"]["branch"],
            emit=_quiet,
            request_id="card",
        )
    kept = ("branch", "target", "merged", "removed_branches", "kept_branches")
    return {key: done[key] for key in (*kept, "has_remote")}


def _pull_request(engine: Engine, record: dict[str, Any]) -> dict[str, Any]:
    path = record["path"]
    with engine.project_lock(path):
        folder = engine.listed_folder(path)
        _same(record, chatpublish.pull_request_fingerprint(engine, path))
        return pullrequest.create_pull_request(
            engine.tools, folder, record["changes"], emit=_quiet, request_id="card"
        )


def _github(engine: Engine, record: dict[str, Any]) -> dict[str, Any]:
    path, changes = record["path"], record["changes"]
    with engine.project_lock(path):
        _same(record, chatpublish.github_fingerprint(engine, path))
        folder, manifest = chatpublish.github_project(engine, path)
        return publish.create_github_repo(
            engine.tools,
            folder,
            manifest,
            # The card only confirms a public repository after its own tick.
            changes | {"confirm_public": True},
            emit=_quiet,
            request_id="card",
        )


def _docker(engine: Engine, record: dict[str, Any]) -> dict[str, Any]:
    path = record["path"]
    with engine.project_lock(path):
        _same(record, chatpublish.docker_fingerprint(engine, path))
        folder, manifest, env = chatpublish.docker_project(engine, path)
        done = docker_publish.push_docker_project(
            engine.tools,
            folder,
            manifest,
            env,
            record["changes"]["hub_user"],
            emit=_quiet,
            request_id="card",
        )
        engine.remember_hub_links(folder, done["image_refs"])
    return {"images": done["image_refs"], "unchanged": done["unchanged"]}


def _check(engine: Engine, record: dict[str, Any]) -> dict[str, Any]:
    path = record["path"]
    with engine.project_lock(path):
        _same(record, chatcheck.check_fingerprint(engine, path))
        done = engine.check_for_card(path)
    for check in done["checks"]:
        if "tail" in check:
            lines = [_ANSI.sub("", line)[:MAX_LINE] for line in check["tail"]]
            check["tail"] = lines[-MAX_LINES:]
    return done


def _project(engine: Engine, record: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    path, draft_id = record["path"], record["changes"]["draft_id"]
    _same(record, chatcreate.project_fingerprint(engine, draft_id, path))
    stored = engine.store.get(draft_id)
    wanted = stored["draft"]
    draft = chatcreate.local_only(wanted)
    revision = stored["revision"]
    if draft != wanted:
        saved = engine.store.update_from_app(draft_id, revision, draft)
        revision = saved["revision"]
    done = engine.generate_project(draft_id, path)
    if done["ok"]:
        return "done", {
            "target": done["project_path"],
            "warnings": done["warnings"][:10],
        }
    # Nothing left the computer: the draft goes back to the inbox as the user had it.
    reopened = engine.store.reopen(
        draft_id, rendered_fingerprint=render_fingerprint(draft)
    )
    if draft != wanted:
        engine.store.update_from_app(draft_id, reopened["revision"], wanted)
    return "failed", {
        "code": (done.get("error") or {}).get("code", "internal_error"),
        "step": done["failed_step"],
        "target": done["project_path"],
        "reopened": True,
    }


def _quiet(line: dict[str, Any]) -> None:
    """Progress and program output are not kept."""
