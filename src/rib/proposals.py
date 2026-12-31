"""Retrofits a chat proposed (docs/contract.md, section 3.5).

A chat never changes a project. It leaves a proposal here; the app shows it in the
inbox, fills in the dialog, and only the user's click runs it. One JSON file per
project, so a new proposal replaces the old one.
"""

from __future__ import annotations

import json
import re
import secrets
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from .errors import RibError
from .fsutil import atomic_write_text

TTL = timedelta(days=7)
_ID = re.compile(r"^p-[0-9a-f]{12}$")
_STAMP = "%Y-%m-%dT%H:%M:%SZ"


class ProposalBook:
    def __init__(
        self, root: Path, *, now: Callable[[], datetime] = lambda: datetime.now(UTC)
    ) -> None:
        self.root = root
        self._now = now

    def save(self, path: str, name: str, changes: dict[str, Any]) -> str:
        for old in self.list():
            if old["path"] == path:
                self._file(old["proposal_id"]).unlink(missing_ok=True)
        record = {
            "proposal_id": "p-" + secrets.token_hex(6),
            "path": path,
            "project_name": name,
            "changes": changes,
            "created_at": self._now().strftime(_STAMP),
        }
        self.root.mkdir(parents=True, exist_ok=True)
        atomic_write_text(
            self._file(record["proposal_id"]), json.dumps(record, ensure_ascii=False)
        )
        return record["proposal_id"]

    def list(self) -> list[dict[str, Any]]:
        """Waiting proposals, newest first. Old and unreadable ones are left out."""
        found = []
        for file in self.root.glob("*.json"):
            if not _ID.fullmatch(file.stem):
                continue
            try:
                record = json.loads(file.read_text(encoding="utf-8"))
                made = datetime.strptime(record["created_at"], _STAMP)
                expired = self._now() - made.replace(tzinfo=UTC) > TTL
                record["path"], record["project_name"], record["changes"]
                if record["proposal_id"] != file.stem:
                    continue
            except (OSError, ValueError, KeyError, TypeError):
                continue
            if expired:
                file.unlink(missing_ok=True)
                continue
            found.append(record)
        found.sort(key=lambda record: record["created_at"], reverse=True)
        return found

    def discard(self, proposal_id: str) -> None:
        if not _ID.fullmatch(proposal_id):
            raise RibError(
                "invalid_request", "unknown proposal", {"field": "proposal_id"}
            )
        self._file(proposal_id).unlink(missing_ok=True)

    def _file(self, proposal_id: str) -> Path:
        return self.root / f"{proposal_id}.json"
