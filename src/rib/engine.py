"""The engine's line protocol for the app (docs/contract.md, part B).

One JSON object per line on stdin, one or more JSON lines back on stdout. Every line has
`v` (version, 1) and `id`. `generate` and `resume` do not exist yet and answer
`not_available`. Nothing here keeps a server running: the app starts `rib engine` and
talks to it through the pipes.
"""

from __future__ import annotations

import json
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any, TextIO

from . import catalog
from .check import Environment, check_draft, check_target, display_path
from .errors import RibError
from .messages import text
from .names import derive_names
from .settings import (
    default_drafts_dir,
    default_settings_path,
    load_settings,
    save_settings,
)
from .store import DraftStore
from .system import SystemEnvironment

PROTOCOL_VERSION = 1
MAX_LINE_BYTES = 1_000_000
NOT_AVAILABLE_YET = frozenset(
    {
        "list_recipes",
        "save_recipe",
        "rename_recipe",
        "delete_recipe",
        "generate",
        "resume",
    }
)

EnvFactory = Callable[[dict[str, Any]], Environment]


def system_environment(settings: dict[str, Any]) -> Environment:
    return SystemEnvironment(
        project_root=Path(settings["project_root"]).expanduser(),
        catalog=catalog.catalog_kinds(),
        preset_ids=catalog.preset_ids(),
        default_apps=settings["default_apps"],
        editor=settings["editor"],
    )


def _error(request_id: Any, error: RibError) -> dict[str, Any]:
    return {
        "v": PROTOCOL_VERSION,
        "id": request_id,
        "type": "error",
        "code": error.code,
        "message": error.message,
        "details": error.details,
        **error.extra,
    }


def _invalid(reason: str, **details: Any) -> RibError:
    return RibError(
        "invalid_request", text("error.invalid_request"), {"reason": reason, **details}
    )


class Engine:
    def __init__(
        self,
        settings_path: Path | None = None,
        store: DraftStore | None = None,
        env_factory: EnvFactory = system_environment,
    ) -> None:
        self.settings_path = settings_path or default_settings_path()
        self.store = store or DraftStore(
            default_drafts_dir(),
            catalog_ids=set(catalog.catalog_kinds()),
            preset_ids=catalog.preset_ids(),
        )
        self.env_factory = env_factory
        self._handlers: dict[str, Callable[[dict[str, Any]], dict[str, Any]]] = {
            "get_options": self._get_options,
            "get_settings": self._get_settings,
            "save_settings": self._save_settings,
            "list_inbox": self._list_inbox,
            "get_draft": self._get_draft,
            "update_draft": self._update_draft,
            "discard_draft": self._discard_draft,
            "derive_names": self._derive_names,
            "check_target": self._check_target,
            "check_draft": self._check_draft,
        }

    # --- one line in, lines out ---------------------------------------------------

    def handle_line(self, line: str) -> list[dict[str, Any]]:
        try:
            message = json.loads(line)
        except (json.JSONDecodeError, RecursionError):
            return [_error(None, _invalid("not valid JSON"))]
        return self.handle(message)

    def handle(self, message: Any) -> list[dict[str, Any]]:
        request_id = message.get("id") if isinstance(message, dict) else None
        if not isinstance(request_id, (str, int)) or isinstance(request_id, bool):
            request_id = None
        try:
            if not isinstance(message, dict):
                raise _invalid("a request must be an object")
            if message.get("v") != PROTOCOL_VERSION:
                raise _invalid("unsupported version", supported=PROTOCOL_VERSION)
            if request_id is None:
                raise _invalid("id is required (text or number)")
            kind = message.get("type")
            if not isinstance(kind, str):
                raise _invalid("type is required")
            if kind in NOT_AVAILABLE_YET:
                raise RibError(
                    "not_available", text("error.not_available"), {"type": kind}
                )
            handler = self._handlers.get(kind)
            if handler is None:
                raise _invalid("unknown type", type=kind[:50])
            data = handler(message)
        except RibError as error:
            return [_error(request_id, error)]
        except Exception as error:  # noqa: BLE001 - last line of defence, never leak details
            print(f"internal error: {type(error).__name__}", file=sys.stderr)
            return [
                _error(
                    request_id, RibError("internal_error", text("error.internal_error"))
                )
            ]
        return [
            {
                "v": PROTOCOL_VERSION,
                "id": request_id,
                "type": "result",
                "ok": True,
                **data,
            }
        ]

    # --- helpers --------------------------------------------------------------------

    def _settings(self) -> dict[str, Any]:
        return load_settings(self.settings_path)

    @staticmethod
    def _field(
        message: dict[str, Any], name: str, kind: type | tuple[type, ...]
    ) -> Any:
        value = message.get(name)
        if not isinstance(value, kind) or isinstance(value, bool) and kind is int:
            raise _invalid(f"{name} is missing or has the wrong type", field=name)
        return value

    # --- handlers -------------------------------------------------------------------

    def _get_options(self, message: dict[str, Any]) -> dict[str, Any]:
        settings = self._settings()
        revision = self.env_factory(settings).template_revision()
        return catalog.options_for_app(settings, revision)

    def _get_settings(self, message: dict[str, Any]) -> dict[str, Any]:
        return self._settings()

    def _save_settings(self, message: dict[str, Any]) -> dict[str, Any]:
        values = {
            key: value
            for key, value in message.items()
            if key not in {"v", "id", "type"}
        }
        return save_settings(values, self.settings_path)

    def _list_inbox(self, message: dict[str, Any]) -> dict[str, Any]:
        return {"drafts": self.store.list_inbox()}

    def _get_draft(self, message: dict[str, Any]) -> dict[str, Any]:
        return self.store.get(self._field(message, "draft_id", str))

    def _update_draft(self, message: dict[str, Any]) -> dict[str, Any]:
        draft_id = self._field(message, "draft_id", str)
        base_revision = self._field(message, "base_revision", int)
        return self.store.update_from_app(draft_id, base_revision, message.get("draft"))

    def _discard_draft(self, message: dict[str, Any]) -> dict[str, Any]:
        return self.store.discard(self._field(message, "draft_id", str))

    def _derive_names(self, message: dict[str, Any]) -> dict[str, Any]:
        project_name = self._field(message, "project_name", str)
        names = derive_names(project_name)
        return {
            "project_name": project_name,
            "folder_name": names.folder,
            "package_name": names.package,
            "repo_name": names.repo,
        }

    def _check_target(self, message: dict[str, Any]) -> dict[str, Any]:
        target_dir = self._field(message, "target_dir", str)
        root = Path(self._settings()["project_root"]).expanduser()
        result = check_target(target_dir, root)
        return {"target_dir": display_path(result.path), "status": result.state}

    def _check_draft(self, message: dict[str, Any]) -> dict[str, Any]:
        target_dir = self._field(message, "target_dir", str)
        env = self.env_factory(self._settings())
        return check_draft(message.get("draft"), target_dir, env)


def _read_line(stream: TextIO) -> str | None:
    """Read one line, at most MAX_LINE_BYTES. Returns None at the end, "" for a too long line."""
    line = stream.readline(MAX_LINE_BYTES + 1)
    if line == "":
        return None
    if len(line) > MAX_LINE_BYTES and not line.endswith("\n"):
        while True:  # drain the rest of the oversized line
            rest = stream.readline(MAX_LINE_BYTES)
            if rest == "" or rest.endswith("\n"):
                break
        return ""
    return line


def serve(stdin: TextIO, stdout: TextIO, engine: Engine | None = None) -> None:
    """Answer requests until stdin is closed."""
    engine = engine or Engine()
    while (line := _read_line(stdin)) is not None:
        if line == "":
            replies = [_error(None, _invalid("line too long", limit=MAX_LINE_BYTES))]
        elif line.strip() == "":
            continue
        else:
            replies = engine.handle_line(line)
        stdout.writelines(
            json.dumps(reply, ensure_ascii=False) + "\n" for reply in replies
        )
        stdout.flush()
