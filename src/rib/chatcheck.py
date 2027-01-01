"""Checks of a project started from a card in the chat (docs/contract.md, 3.11).

The checks run the project's own code, so they need the user's click. The card shows
the last lines of a failed check; the model only ever learns which ones passed.
"""

from __future__ import annotations

import hashlib
import json
from typing import Any

from .engine import Engine
from .refit import _answers
from .retrofit import _run_checks_for


def propose_check(engine: Engine, path: str, name: str) -> dict[str, Any]:
    planned = _planned(engine, path)
    if not planned:
        return {"ok": True, "proposed": False, "blocked": "no_checks"}
    proposal_id = engine.proposals.save(
        path,
        name,
        {},
        kind="check",
        preview={"commands": planned},
        fingerprint=check_fingerprint(engine, path),
    )
    return {
        "ok": True,
        "proposed": True,
        "proposal_id": proposal_id,
        "checks": [item["name"] for item in planned],
    }


def check_fingerprint(engine: Engine, path: str) -> str:
    """Bound to what runs, not to the state of the files: checking them as they are
    now is the point."""
    shown = json.dumps(_planned(engine, path), sort_keys=True)
    return hashlib.sha256(shown.encode("utf-8")).hexdigest()


def last_check(engine: Engine, path: str) -> dict[str, Any] | None:
    """The newest finished run from a card: names and green or red, nothing else."""
    record = engine.proposals.last_done(path, "check")
    if record is None:
        return None
    result = record["result"]
    return {
        "at": record["claimed_at"],
        "all_ok": result["all_ok"],
        "checks": [{"name": c["name"], "ok": c["ok"]} for c in result["checks"]],
    }


def _planned(engine: Engine, path: str) -> list[dict[str, str]]:
    _, manifest = engine.readable_project(path)
    answers, _ = _answers(manifest)
    planned = _run_checks_for(answers, str(answers.get("frontend_dir") or ""), None)
    return [
        {"name": name, "command": " ".join(argv), "folder": sub}
        for name, argv, sub in planned
    ]
