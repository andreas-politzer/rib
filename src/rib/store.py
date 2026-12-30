"""The draft inbox: one JSON file per draft (docs/contract.md, sections 2.1 and 3).

The MCP server and the app both use it, possibly at the same time, so every change
happens under a file lock and files are replaced atomically. Nothing here runs a project.
"""

from __future__ import annotations

import json
import os
import re
import secrets
from collections.abc import Callable, Collection, Generator
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from . import catalog
from .backends import backend_of
from .draft import TOP_LEVEL_FIELDS, validate_draft
from .errors import RibError
from .fsutil import atomic_write_text
from .messages import text
from .oslock import exclusive, process_alive
from .packages import base_name

OPEN = "open"
RUNNING = "running"
FAILED_RESUMABLE = "failed_resumable"
# Failed steps after which the inputs can still be changed: all of them run locally.
REOPENABLE_STEPS = (
    "validate",
    "create_project",
    "install_packages",
    "install_frontend",
    "verify_project",
    "verify_frontend",
    "verify_desktop",
    "init_git",
)
# A failed package install may use the same folder again (contract 1.4, Reopen).
REUSABLE_FOLDER_STEPS = ("install_packages", "install_frontend")
COMPLETED = "completed"
DISCARDED = "discarded"
EXPIRED = "expired"

SOURCES = ("chat", "app")
DEFAULT_TTL = timedelta(days=7)
_DRAFT_ID = re.compile(r"^[A-Za-z0-9_-]{8,40}$")
_ALLOWED_TRANSITIONS = {
    OPEN: {RUNNING, DISCARDED},
    RUNNING: {FAILED_RESUMABLE, COMPLETED},
    FAILED_RESUMABLE: {RUNNING, OPEN, DISCARDED},
}


def _utc_now() -> datetime:
    return datetime.now(UTC)


def _stamp(moment: datetime) -> str:
    return moment.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def _parse(stamp: str) -> datetime:
    return datetime.strptime(stamp, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=UTC)


def _alive(pid: Any) -> bool:
    """Is a process with this id running? (A run whose engine died can be resumed.)"""
    if not isinstance(pid, int) or pid <= 0:
        return False
    if pid == os.getpid():
        return True
    return process_alive(pid)


def _changed_fields(old: dict[str, Any], new: dict[str, Any]) -> list[str]:
    return sorted(
        field for field in TOP_LEVEL_FIELDS if old.get(field) != new.get(field)
    )


class DraftStore:
    def __init__(
        self,
        root: Path,
        *,
        catalog_ids: Collection[str] | None = None,
        preset_ids: Collection[str] | None = None,
        ttl: timedelta = DEFAULT_TTL,
        now: Callable[[], datetime] = _utc_now,
    ) -> None:
        self.root = root
        self.catalog_ids = catalog_ids
        self.preset_ids = preset_ids
        self.ttl = ttl
        self._now = now

    # --- public API -------------------------------------------------------------

    def open_draft(
        self,
        draft: Any,
        *,
        draft_id: str | None = None,
        base_revision: int | None = None,
        source: str = "chat",
    ) -> dict[str, Any]:
        """Create a draft, or replace an open one completely (contract 3.2 and 3.3)."""
        if source not in SOURCES:
            raise ValueError(f"unknown source: {source}")
        checked = validate_draft(
            draft, catalog_ids=self.catalog_ids, preset_ids=self.preset_ids
        )
        if source == "chat" and checked["frontend_extra_packages"]:
            raise RibError(
                "invalid_draft",
                "frontend_extra_packages: can only be set in the app",
                {
                    "field": "frontend_extra_packages",
                    "reason": "can only be set in the app",
                },
            )
        if source == "chat" and checked["extra_packages"]:
            raise RibError(
                "invalid_draft",
                "extra_packages: can only be set in the app",
                {
                    "field": "extra_packages",
                    "reason": "can only be set in the app; use suggested_extra_packages",
                },
            )
        warnings = []
        outside = []
        for name in checked["suggested_extra_packages"]:
            backend = backend_of(checked["ecosystems"])
            language = backend.id if backend is not None else "python"
            key = base_name(language, name)
            base = catalog.catalog_names(language).get(key, key)
            if self.catalog_ids is not None and base in self.catalog_ids:
                warnings.append(
                    f"Package '{name}' is in the catalog. Put '{base}' into "
                    "catalog_packages instead; it was removed from the suggestions."
                )
            else:
                outside.append(name)
                warnings.append(
                    f"Package '{name}' is not in the catalog and stays inactive."
                )
        checked = {**checked, "suggested_extra_packages": outside}
        moment = _stamp(self._now())
        with self._locked():
            if draft_id is None:
                if base_revision is not None:
                    raise RibError(
                        "invalid_draft",
                        "base_revision: needs a draft_id",
                        {"field": "base_revision"},
                    )
                record = {
                    "draft_id": secrets.token_urlsafe(9),
                    "revision": 1,
                    "status": OPEN,
                    "source": source,
                    "created_at": moment,
                    "updated_at": moment,
                    "changed_fields": [],
                    "previous_draft": None,
                    "draft": checked,
                }
            else:
                record = self._read(draft_id)
                if not isinstance(base_revision, int) or isinstance(
                    base_revision, bool
                ):
                    raise RibError(
                        "invalid_draft",
                        "base_revision: is required to update",
                        {"field": "base_revision"},
                    )
                if record["status"] != OPEN:
                    raise self._locked_error(record)
                if base_revision != record["revision"]:
                    raise RibError(
                        "revision_conflict",
                        "The draft was changed in the meantime.",
                        {"current_revision": record["revision"]},
                        {"current_draft": record["draft"]},
                    )
                if source == "chat":
                    # Packages the person approved in the app survive a chat update.
                    checked = {
                        **checked,
                        "extra_packages": record["draft"].get("extra_packages", []),
                        # Not where the chat removed the frontend part.
                        "frontend_extra_packages": (
                            record["draft"].get("frontend_extra_packages", [])
                            if "frontend" in checked["ecosystems"]
                            else []
                        ),
                    }
                record.update(
                    revision=record["revision"] + 1,
                    source=source,
                    updated_at=moment,
                    changed_fields=_changed_fields(record["draft"], checked),
                    previous_draft=record["draft"],
                    draft=checked,
                )
            self._write(record)
        return {
            "ok": True,
            "draft_id": record["draft_id"],
            "revision": record["revision"],
            "status": record["status"],
            "warnings": warnings,
        }

    def create_from_app(self, draft: Any) -> dict[str, Any]:
        """The app saves a draft that has no id yet (revision 1)."""
        result = self.open_draft(draft, source="app")
        return {key: result[key] for key in ("ok", "draft_id", "revision", "status")}

    def update_from_app(
        self, draft_id: str, base_revision: int, draft: Any
    ) -> dict[str, Any]:
        """The app saves a changed draft. Same rules as an update from the chat."""
        result = self.open_draft(
            draft, draft_id=draft_id, base_revision=base_revision, source="app"
        )
        return {key: result[key] for key in ("ok", "draft_id", "revision", "status")}

    def get(self, draft_id: str) -> dict[str, Any]:
        with self._locked():
            record = self._read(draft_id)
        return self._view(record)

    def list_inbox(self) -> list[dict[str, Any]]:
        """Open drafts, newest first."""
        with self._locked():
            records = [
                self._read(path.stem)
                for path in self.root.glob("*.json")
                if _DRAFT_ID.fullmatch(path.stem)
            ]
        open_records = [record for record in records if record["status"] == OPEN]
        open_records.sort(key=lambda record: record["updated_at"], reverse=True)
        return [
            {
                "draft_id": record["draft_id"],
                "project_name": record["draft"]["project_name"],
                "revision": record["revision"],
                "status": record["status"],
                "source": record["source"],
                "updated_at": record["updated_at"],
                "changed_fields": record["changed_fields"],
            }
            for record in open_records
        ]

    def discard(self, draft_id: str) -> dict[str, Any]:
        record = self.set_status(draft_id, DISCARDED)
        return {"ok": True, "draft_id": record["draft_id"], "status": record["status"]}

    def set_status(self, draft_id: str, new_status: str) -> dict[str, Any]:
        """Move a draft along its life cycle (open, running, failed_resumable, completed, discarded)."""
        with self._locked():
            record = self._read(draft_id)
            if new_status not in _ALLOWED_TRANSITIONS.get(record["status"], set()):
                raise self._locked_error(record)
            record["status"] = new_status
            record["updated_at"] = _stamp(self._now())
            self._write(record)
        return self._view(record)

    # --- runs (the engine's `generate` and `resume`) -----------------------------------

    def start_run(self, draft_id: str, target_dir: str) -> dict[str, Any]:
        """open -> running. Returns the stored draft and its new run record."""
        with self._locked():
            record = self._read(draft_id)
            if record["status"] != OPEN:
                raise self._locked_error(record)
            record["status"] = RUNNING
            record["continue"] = None
            record["updated_at"] = _stamp(self._now())
            record["run"] = {
                "target_dir": target_dir,
                "done": [],
                "state": None,
                "repo_url": None,
                "image_ref": None,
                "image_refs": [],
                "local_image": None,
                "local_images": [],
                "failed_step": None,
                "pid": os.getpid(),
            }
            self._write(record)
        return record

    def reopen(
        self, draft_id: str, *, rendered_fingerprint: str | None = None
    ) -> dict[str, Any]:
        """failed_resumable -> open, only when the run stopped before anything left the
        machine (step validate up to init_git): GitHub and Docker were not touched, so
        the inputs can be changed and a new run started. If the project folder was
        already created it stays and blocks the same target; the user picks another
        folder or removes it. Only after a failed package install, where nothing in the
        folder depends on the packages, the same folder can be used again as long as
        the files stay the same: then `rendered_fingerprint` is kept as `continue`.
        Returns the draft like `get`."""
        with self._locked():
            record = self._read(draft_id)
            run = record.get("run")
            if not (
                record["status"] == FAILED_RESUMABLE
                and isinstance(run, dict)
                and run.get("failed_step") in REOPENABLE_STEPS
            ):
                raise RibError("resume_not_possible", text("error.resume_not_possible"))
            record["status"] = OPEN
            record["continue"] = (
                {"target_dir": run["target_dir"], "fingerprint": rendered_fingerprint}
                if rendered_fingerprint
                and run.get("failed_step") in REUSABLE_FOLDER_STEPS
                else None
            )
            record["run"] = None
            record["updated_at"] = _stamp(self._now())
            self._write(record)
            return self._view(record)

    def get_continuation(self, draft_id: str) -> dict[str, str] | None:
        """The folder of a failed package install that may be used again, or None."""
        with self._locked():
            record = self._read(draft_id)
        cont = record.get("continue")
        if record["status"] == OPEN and isinstance(cont, dict):
            return {
                "target_dir": cont["target_dir"],
                "fingerprint": cont["fingerprint"],
            }
        return None

    def correct_image_push(
        self,
        draft_id: str,
        *,
        targets: list[str] | None = None,
        hub_user: str | None = None,
    ) -> None:
        """Change where the image goes (and the Docker Hub name) of a project whose
        Docker push stopped. Nothing that is already built depends on it."""
        with self._locked():
            record = self._read(draft_id)
            run = record.get("run")
            draft = record["draft"]
            if not (
                record["status"] == FAILED_RESUMABLE
                and isinstance(run, dict)
                and run.get("failed_step") == "push_docker_image"
            ):
                raise RibError("resume_not_possible", text("error.resume_not_possible"))
            new_targets = (
                list(draft.get("docker_push", [])) if targets is None else targets
            )
            new_user = (
                draft.get("docker_hub_user", "") if hub_user is None else hub_user
            )
            if "ghcr" in new_targets and not run.get("repo_url"):
                raise RibError(
                    "invalid_draft",
                    "docker_push: ghcr needs a repository",
                    {
                        "field": "docker_push",
                        "reason": "ghcr needs a repository",
                        "reason_key": "draft.docker_ghcr_needs_github",
                    },
                )
            if "dockerhub" in new_targets and not new_user:
                raise RibError(
                    "invalid_draft",
                    "docker_hub_user: is required to push to Docker Hub",
                    {
                        "field": "docker_hub_user",
                        "reason": "is required to push to Docker Hub",
                        "reason_key": "draft.docker_hub_user_required",
                    },
                )
            draft["docker_push"] = new_targets
            draft["docker_hub_user"] = new_user
            record["updated_at"] = _stamp(self._now())
            self._write(record)

    def resume_run(self, draft_id: str) -> dict[str, Any]:
        """failed_resumable (or a run whose engine process is gone) -> running."""
        with self._locked():
            record = self._read(draft_id)
            run = record.get("run")
            resumable = isinstance(run, dict) and (
                record["status"] == FAILED_RESUMABLE
                or (record["status"] == RUNNING and not _alive(run.get("pid")))
            )
            if not resumable:
                raise RibError("resume_not_possible", text("error.resume_not_possible"))
            record["status"] = RUNNING
            record["updated_at"] = _stamp(self._now())
            run["failed_step"] = None
            run["pid"] = os.getpid()
            self._write(record)
        return record

    def save_run(self, draft_id: str, run: dict[str, Any]) -> None:
        """Remember how far a running project is."""
        with self._locked():
            record = self._read(draft_id)
            record["run"] = run
            self._write(record)

    def end_run(self, draft_id: str, status: str, run: dict[str, Any]) -> None:
        """running -> completed or failed_resumable."""
        if status not in (COMPLETED, FAILED_RESUMABLE):
            raise ValueError(f"a run cannot end as {status}")
        with self._locked():
            record = self._read(draft_id)
            record["status"] = status
            record["updated_at"] = _stamp(self._now())
            record["run"] = run
            self._write(record)

    # --- internals --------------------------------------------------------------

    @contextmanager
    def _locked(self) -> Generator[None]:
        with exclusive(self.root / ".lock"):
            yield

    def _path(self, draft_id: Any) -> Path:
        if not isinstance(draft_id, str) or not _DRAFT_ID.fullmatch(draft_id):
            raise RibError("draft_not_found", "The draft is unknown or has expired.")
        return self.root / f"{draft_id}.json"

    def _read(self, draft_id: str) -> dict[str, Any]:
        path = self._path(draft_id)
        try:
            record = json.loads(path.read_text(encoding="utf-8"))
        except (FileNotFoundError, json.JSONDecodeError):
            raise RibError(
                "draft_not_found", "The draft is unknown or has expired."
            ) from None
        if not isinstance(record, dict) or record.get("draft_id") != draft_id:
            raise RibError("draft_not_found", "The draft is unknown or has expired.")
        if (
            record["status"] == OPEN
            and self._now() - _parse(record["updated_at"]) > self.ttl
        ):
            record["status"] = EXPIRED
            self._write(record)
        return record

    def _write(self, record: dict[str, Any]) -> None:
        atomic_write_text(
            self._path(record["draft_id"]),
            json.dumps(record, ensure_ascii=False, indent=2) + "\n",
        )

    @staticmethod
    def _locked_error(record: dict[str, Any]) -> RibError:
        return RibError(
            "draft_locked",
            "The draft can no longer be changed.",
            {"status": record["status"]},
        )

    @staticmethod
    def _view(record: dict[str, Any]) -> dict[str, Any]:
        return {
            "draft_id": record["draft_id"],
            "revision": record["revision"],
            "status": record["status"],
            "source": record["source"],
            "changed_fields": record["changed_fields"],
            "draft": record["draft"],
        }
