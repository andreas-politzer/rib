"""Carrying out what the user confirmed on a card (`rib card-run <id>`).

A process of its own: it goes on when the chat application closes the MCP server.
Only a claimed proposal is run, and only if the project is still as it was shown.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path
from typing import Any

from . import chatretrofit
from .engine import Engine
from .errors import RibError

# Of an error, only what names no path and holds no program output.
_ERROR_DETAILS = ("reason", "step", "rolled_back")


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
        status, result = _retrofit(engine, record)
        engine.proposals.finish(proposal_id, status, result)
    return 0 if status == "done" else 1


def _retrofit(engine: Engine, record: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    path, changes = record["path"], record["changes"]

    def unchanged() -> None:
        shown = chatretrofit.preview(engine, path, changes)
        if not shown["ok"] or record.get("fingerprint") != chatretrofit.fingerprint(
            engine, path, shown
        ):
            raise RibError("project_changed", "The project changed since the preview.")

    try:
        done = engine.run_retrofit(
            path,
            changes,
            run_checks=True,
            emit=lambda line: None,
            request_id="card",
            before=unchanged,
        )
    except RibError as error:
        safe = {k: error.details[k] for k in _ERROR_DETAILS if k in error.details}
        return "failed", {"code": error.code, **safe}
    except Exception as error:  # noqa: BLE001 - never leak details of the unexpected
        return "failed", {"code": "internal_error", "reason": type(error).__name__}
    return "done", {
        "branch": done["branch"],
        "by_hand": len(done["by_hand"]),
        "checks": [
            {key: check[key] for key in ("name", "ok", "skipped") if key in check}
            for check in done["checks"]
        ],
    }
