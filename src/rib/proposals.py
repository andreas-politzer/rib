"""Changes a chat proposed (docs/contract.md, section 3.5).

A model never changes a project. It leaves a proposal here. The user confirms it,
on the card in the chat or in the app's inbox, and only then it runs. One JSON file
per proposal; for each project only the newest one can be confirmed.

Status: open -> running -> done or failed; replaced and discarded end an open one.
Several processes use these files (the app's engine, one or more `rib mcp`, the
process that runs a confirmed card), so every change happens under a file lock.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import re
import secrets
from collections.abc import Callable, Generator
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from .errors import RibError
from .fsutil import atomic_write_text
from .oslock import exclusive, is_locked

TTL = timedelta(days=7)
# A confirmed run that has not reported back by now never started.
START_LIMIT = timedelta(seconds=90)
_ID = re.compile(r"^p-[0-9a-f]{12}$")
_STAMP = "%Y-%m-%dT%H:%M:%SZ"
WAITING = ("open", "failed")
NOT_IN_INBOX = ("project", "check")
_SHOWN = ("proposal_id", "path", "project_name", "changes", "created_at", "status")


class ProposalBook:
    def __init__(
        self, root: Path, *, now: Callable[[], datetime] = lambda: datetime.now(UTC)
    ) -> None:
        self.root = root
        self._now = now

    def save(
        self,
        path: str,
        name: str,
        changes: dict[str, Any],
        *,
        kind: str = "retrofit",
        **details: Any,
    ) -> str:
        with self._locked():
            older = [r for r in self._records() if r["path"] == path]
            if any(r["status"] == "running" for r in older):
                raise RibError(
                    "project_busy",
                    "A confirmed change of this project is still running.",
                )
            for old in older:
                if old.get("kind", "retrofit") == kind and old["status"] in WAITING:
                    self._write({**old, "status": "replaced"})
            record = {
                "proposal_id": "p-" + secrets.token_hex(6),
                "kind": kind,
                "path": path,
                "project_name": name,
                "changes": changes,
                "created_at": self._stamp(),
                "status": "open",
                **details,
            }
            self._write(record)
        return record["proposal_id"]

    def list(self) -> list[dict[str, Any]]:
        """What the inbox shows, newest first: what still waits or has failed. A new
        project waits there as its draft, and a check of a project is not kept."""
        with self._locked():
            found = [
                r
                for r in self._records()
                if r["status"] in WAITING
                and r.get("kind", "retrofit") not in NOT_IN_INBOX
            ]
        found.sort(key=lambda record: record["created_at"], reverse=True)
        return [view(record) for record in found]

    def last_done(self, path: str, kind: str) -> dict[str, Any] | None:
        with self._locked():
            done = [
                r
                for r in self._records()
                if r["path"] == path and r.get("kind") == kind and r["status"] == "done"
            ]
        return max(done, key=lambda record: record["claimed_at"], default=None)

    def get(self, proposal_id: str) -> dict[str, Any] | None:
        with self._locked():
            return self._read(proposal_id)

    def discard(self, proposal_id: str) -> None:
        """Take it out of the inbox. A running or finished one stays as it is."""
        with self._locked():
            record = self._read(proposal_id)
            if record and record["status"] in WAITING:
                self._write({**record, "status": "discarded"})

    def add_key(self, proposal_id: str) -> str:
        """The one-time key of the card. Only its hash is stored."""
        key = secrets.token_hex(16)
        with self._locked():
            record = self._read(proposal_id)
            if record is None:
                raise _gone()
            self._write({**record, "key_hash": _hash(key)})
        return key

    def with_key(self, proposal_id: str, key: str) -> dict[str, Any]:
        """The record, only for whoever holds the key of its card."""
        record = self.get(proposal_id)
        if record is None or not hmac.compare_digest(
            str(record.get("key_hash", "")), _hash(key)
        ):
            raise _gone()
        return record

    def claim(self, proposal_id: str, key: str) -> None:
        """Open -> running. Succeeds exactly once."""
        with self._locked():
            record = self._read(proposal_id)
            if record is None or not hmac.compare_digest(
                str(record.get("key_hash", "")), _hash(key)
            ):
                raise _gone()
            self._start(record)

    def claim_in_app(self, proposal_id: str) -> None:
        """The same from the app's inbox: there the user needs no card key."""
        with self._locked():
            record = self._read(proposal_id)
            if record is None:
                raise _gone()
            self._start(record)

    def _start(self, record: dict[str, Any]) -> None:
        if record["status"] != "open":
            raise RibError("proposal_used", "This card has already been used.")
        self._write({**record, "status": "running", "claimed_at": self._stamp()})

    @contextmanager
    def running(self, proposal_id: str) -> Generator[dict[str, Any] | None]:
        """Held by the process that carries a claimed proposal out, for as long as it
        lives. None: there is nothing to do."""
        if not _ID.fullmatch(proposal_id):
            yield None
            return
        with exclusive(self.root / f"{proposal_id}.run"):
            with self._locked():
                record = self._read(proposal_id)
                start = bool(
                    record
                    and record["status"] == "running"
                    and not record.get("started")
                )
                if record and start:
                    self._write({**record, "started": True})
            yield record if start else None

    def finish(self, proposal_id: str, status: str, result: dict[str, Any]) -> None:
        with self._locked():
            record = self._read(proposal_id)
            if record and record["status"] == "running":
                self._write({**record, "status": status, "result": result})

    def _records(self) -> Generator[dict[str, Any]]:
        for file in self.root.glob("*.json"):
            record = self._read(file.stem)
            if record is not None:
                yield record

    def _read(self, proposal_id: str) -> dict[str, Any] | None:
        """One record, up to date: expired ones are removed, and a run whose process
        is gone counts as failed."""
        if not _ID.fullmatch(proposal_id):
            return None
        file = self._file(proposal_id)
        try:
            record = json.loads(file.read_text(encoding="utf-8"))
            made = _time(record["created_at"])
            record["path"], record["project_name"], record["changes"]
            if record["proposal_id"] != proposal_id:
                return None
            record.setdefault("status", "open")  # written by Rib 0.24
            if record["status"] == "running":
                if self._dead(record):
                    record["status"] = "failed"
                    record["result"] = {"code": "interrupted"}
                    self._write(record)
            elif self._now() - made > TTL:
                for leftover in (file, self.root / f"{proposal_id}.run"):
                    leftover.unlink(missing_ok=True)
                return None
        except (OSError, ValueError, KeyError, TypeError):
            return None
        return record

    def _dead(self, record: dict[str, Any]) -> bool:
        if record.get("started"):
            # The run lock is released by the system when its process ends.
            return not is_locked(self.root / f"{record['proposal_id']}.run")
        return self._now() - _time(record["claimed_at"]) > START_LIMIT

    def _write(self, record: dict[str, Any]) -> None:
        self.root.mkdir(parents=True, exist_ok=True)
        atomic_write_text(
            self._file(record["proposal_id"]), json.dumps(record, ensure_ascii=False)
        )

    def _locked(self):
        return exclusive(self.root / "book.lock")

    def _stamp(self) -> str:
        return self._now().strftime(_STAMP)

    def _file(self, proposal_id: str) -> Path:
        return self.root / f"{proposal_id}.json"


def view(record: dict[str, Any]) -> dict[str, Any]:
    """What the app gets of a proposal; never the key of its card."""
    return {
        **{key: record[key] for key in _SHOWN},
        "kind": record.get("kind", "retrofit"),
        "preview": record.get("preview") or {},
        "result": record.get("result"),
    }


def _time(stamp: str) -> datetime:
    return datetime.strptime(stamp, _STAMP).replace(tzinfo=UTC)


def _hash(key: str) -> str:
    return hashlib.sha256(key.encode("utf-8", "replace")).hexdigest()


def _gone() -> RibError:
    return RibError("proposal_gone", "This card is no longer valid.")
