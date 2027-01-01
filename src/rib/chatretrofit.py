"""Proposing parts and catalog packages for a project from a chat (contract, 3.5).

A chat changes nothing in a project. It previews, and it leaves a proposal in the
inbox; the user opens it in the app and runs it there.

Nothing that comes back holds a path on this machine, an address or program output.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

from .engine import Engine
from .errors import RibError

CHAT_CHANGES = (
    "options",
    "ecosystems",
    "addons",
    "frontend_addons",
    "frontend_framework",
    "desktop_identifier",
    "license",
    "catalog_packages",
    "frontend_catalog_packages",
)
_PREVIEW = (
    "available",
    "defaults",
    "present_packages",
    "changes",
    "would_add",
    "would_replace",
    "would_merge",
    "scripts",
    "by_hand",
    "skipped",
    "installs",
    "blocked",
    "branch",
    "checks",
)
# What the card shows of a preview, and what the confirmation is bound to.
_CARD = ("would_add", "would_replace", "would_merge", "scripts", "installs", "branch")
_BOUND = (*_CARD, "by_hand", "skipped", "blocked")
# Error details that are names, ids and paths inside the project.
_DETAILS = (
    "reason",
    "step",
    "rolled_back",
    "field",
    "ecosystems",
    "options",
    "addons",
    "frontend_addons",
    "packages",
    "suggestions",
    "paths",
    "path",
)


def checked(changes: Any) -> dict[str, Any]:
    """A chat may only choose what Rib ships. A package of its own could run code
    while it is installed, which no rollback undoes: that stays in the app."""
    if not isinstance(changes, dict):
        raise RibError(
            "invalid_request", "changes must be an object", {"field": "changes"}
        )
    for name in changes:
        if name not in CHAT_CHANGES:
            raise RibError(
                "invalid_request",
                "Allowed in changes: " + ", ".join(CHAT_CHANGES) + ". Packages outside "
                "the catalog can only be added by the user in the Rib app.",
                {"field": "changes"},
            )
    return changes


def _tools(items: Any) -> list[dict[str, Any]]:
    return [{"status": item.get("status"), "key": item.get("key")} for item in items]


def _safe_details(details: Any) -> dict[str, Any]:
    details = details or {}
    safe = {key: details[key] for key in _DETAILS if key in details}
    if "tools" in details:
        safe["tools"] = _tools(details["tools"])
    return safe


def _failure(error: dict[str, Any]) -> dict[str, Any]:
    return {
        "ok": False,
        "error": {
            "code": error.get("code"),
            "message": error.get("message")
            if error.get("code") == "invalid_request"
            else "The project was not changed. The code and details say why.",
            "details": _safe_details(error.get("details")),
        },
    }


def preview(engine: Engine, path: str, changes: Any) -> dict[str, Any]:
    message: dict[str, Any] = {
        "v": 1,
        "id": "chat",
        "type": "project_retrofit_preview",
        "path": path,
    }
    if changes is not None:
        message["changes"] = checked(changes)
    reply = engine.handle(message)[-1]
    if not reply.get("ok"):
        return _failure(reply)
    shown = {key: reply.get(key) for key in _PREVIEW}
    shown["tools"] = _tools(reply.get("tools") or [])
    shown["uncommitted_changes"] = reply["git"].get("dirty")
    if reply.get("blocked_details") is not None:
        shown["blocked_details"] = _safe_details(
            {"paths": reply["blocked_details"]}
            if isinstance(reply["blocked_details"], list)
            and reply["blocked"] == "in_the_way"
            else reply["blocked_details"]
            if isinstance(reply["blocked_details"], dict)
            else {"tools": reply["blocked_details"]}
        )
    return {"ok": True, **shown}


def fingerprint(engine: Engine, path: str, shown: dict[str, Any]) -> str:
    """The state a proposal was made for: the commit and what would be done. The
    preview blocks a dirty folder, so the commit stands for the files."""
    head = engine.tools.capture(
        ["git", "--no-optional-locks", "rev-parse", "HEAD"], cwd=Path(path)
    )
    state = {key: shown.get(key) for key in _BOUND}
    state["head"] = (head.stdout or "").strip() if head.returncode == 0 else None
    state["version"] = engine.version()
    text = json.dumps(state, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(text.encode("utf-8", "surrogatepass")).hexdigest()


def propose(engine: Engine, path: str, name: str, changes: Any) -> dict[str, Any]:
    """Check the changes like a preview and, if nothing blocks them, put them into
    the app's inbox."""
    if not checked(changes):
        raise RibError("invalid_request", "changes is empty", {"field": "changes"})
    shown = preview(engine, path, changes)
    if not shown["ok"] or shown.get("blocked"):
        return {**shown, "proposed": False}
    proposal_id = engine.proposals.save(
        path,
        name,
        changes,
        preview={key: shown.get(key) for key in _CARD},
        fingerprint=fingerprint(engine, path, shown),
    )
    return {**shown, "proposed": True, "proposal_id": proposal_id}
