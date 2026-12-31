"""Adding parts and catalog packages to a project from a chat (contract, section 3.5).

The run happens in the chat server's process and can take minutes, longer than a chat
application waits for one tool call. A call therefore waits for a while and then
answers `running`; `get_retrofit_status` waits for the rest.

Nothing that comes back holds a path on this machine, an address or program output.
"""

from __future__ import annotations

import secrets
import threading
from typing import Any

from .engine import Engine
from .errors import RibError

# Shorter than the time a chat application gives one tool call.
WAIT_SECONDS = 40.0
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
_RESULT = (
    "branch",
    "previous_branch",
    "added",
    "replaced",
    "merged",
    "scripts",
    "by_hand",
    "skipped",
    "installed",
    "hooks",
    "hooks_command",
    "checks",
)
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


class Job:
    def __init__(self, project_id: str) -> None:
        self.id = "r-" + secrets.token_hex(6)
        self.project_id = project_id
        self.step: str | None = None
        self.answer: dict[str, Any] | None = None
        self.done = threading.Event()

    def shown(self) -> dict[str, Any]:
        head = {"job_id": self.id, "project_id": self.project_id}
        if self.answer is None:
            return {"ok": True, "state": "running", "step": self.step, **head}
        state = "done" if self.answer["ok"] else "failed"
        return {**self.answer, "state": state, **head}


class Jobs:
    """One run at a time, per chat server."""

    def __init__(self, engine: Engine) -> None:
        self.engine = engine
        self._jobs: dict[str, Job] = {}
        self._lock = threading.Lock()

    def start(self, project_id: str, path: str, changes: Any) -> Job:
        changes = checked(changes)
        with self._lock:
            if any(not job.done.is_set() for job in self._jobs.values()):
                raise RibError(
                    "retrofit_busy",
                    "Another project is being changed. Wait for it with "
                    "get_retrofit_status.",
                )
            job = Job(project_id)
            self._jobs[job.id] = job
        # Not a daemon: when the chat closes the pipe, the run still ends or rolls
        # back before the process exits.
        threading.Thread(target=self._run, args=(job, path, changes)).start()
        return job

    def find(self, job_id: str) -> Job:
        job = self._jobs.get(job_id)
        if job is None:
            raise RibError("job_not_found", "No run with this id.")
        return job

    def _run(self, job: Job, path: str, changes: dict[str, Any]) -> None:
        def emit(event: dict[str, Any]) -> None:
            if event.get("type") == "progress" and event.get("status") == "started":
                job.step = event.get("step")

        try:
            reply = self.engine.handle(
                {
                    "v": 1,
                    "id": job.id,
                    "type": "retrofit_project",
                    "path": path,
                    "changes": changes,
                },
                emit,
            )[-1]
            if reply.get("ok"):
                job.answer = {"ok": True, **{key: reply.get(key) for key in _RESULT}}
            else:
                job.answer = _failure(reply)
        finally:
            if job.answer is None:
                job.answer = _failure({"code": "internal_error"})
            job.done.set()
