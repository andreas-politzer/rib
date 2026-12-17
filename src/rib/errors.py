"""Error type shared by all Rib modules.

The error codes are defined in docs/contract.md, section 7.
"""

from __future__ import annotations

from typing import Any


class RibError(Exception):
    """An error with a stable machine-readable code and optional details."""

    def __init__(
        self,
        code: str,
        message: str,
        details: dict[str, Any] | None = None,
        extra: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(f"{code}: {message}")
        self.code = code
        self.message = message
        self.details = details or {}
        self.extra = (
            extra or {}
        )  # Extra top-level fields, e.g. `current_draft` on a conflict.

    def to_dict(self) -> dict[str, Any]:
        return {
            "code": self.code,
            "message": self.message,
            "details": self.details,
            **self.extra,
        }
