"""The engine's line protocol for the app (docs/contract.md, part B).

One JSON object per line on stdin, one or more JSON lines back on stdout. Every line has
`v` (version, 1) and `id`. `generate` and `resume` first send `progress` and `output`
lines while they work, then one `result`. Nothing here keeps a server running: the app
starts `rib engine` and talks to it through the pipes.
"""

from __future__ import annotations

import json
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any, TextIO

from . import catalog, osenv
from .check import Environment, check_draft, check_target, display_path
from .clients import ClientBook
from .errors import RibError
from .messages import text
from .names import derive_names
from .recipes import RecipeBook
from .render import DEFAULT_TEMPLATE_DIR
from .runner import Runner
from .settings import (
    default_drafts_dir,
    default_recipes_dir,
    default_settings_path,
    load_settings,
    save_settings,
)
from .store import DraftStore
from .system import SystemEnvironment, template_revision
from .tools import SubprocessTools, Tools

PROTOCOL_VERSION = 1
MAX_LINE_BYTES = 1_000_000
NOT_AVAILABLE_YET: frozenset[str] = frozenset()

EnvFactory = Callable[[dict[str, Any]], Environment]
Emit = Callable[[dict[str, Any]], None]


def system_environment(
    settings: dict[str, Any], recipes: RecipeBook | None = None
) -> Environment:
    recipes = recipes or RecipeBook(default_recipes_dir())
    revision = template_revision(DEFAULT_TEMPLATE_DIR)
    return SystemEnvironment(
        project_root=Path(settings["project_root"]).expanduser(),
        catalog=catalog.catalog_kinds(),
        preset_ids=set(recipes.ids),
        default_apps=settings["default_apps"],
        editor=settings["editor"],
        terminal=settings.get("terminal", "auto"),
        template_revision=revision,
        preset_revisions=recipes.revisions(revision),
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
        env_factory: EnvFactory | None = None,
        tools: Tools | None = None,
        template_dir: Path = DEFAULT_TEMPLATE_DIR,
        recipes: RecipeBook | None = None,
        clients: ClientBook | None = None,
    ) -> None:
        self.settings_path = settings_path or default_settings_path()
        self.recipes = recipes or RecipeBook(default_recipes_dir())
        self.store = store or DraftStore(
            default_drafts_dir(),
            catalog_ids=set(catalog.catalog_kinds()),
            preset_ids=self.recipes.ids,
        )
        self.env_factory: EnvFactory = env_factory or self._system_environment
        self.tools = tools or SubprocessTools()
        self.template_dir = template_dir
        self.clients = clients or ClientBook(self.tools)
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
            "list_recipes": self._list_recipes,
            "save_recipe": self._save_recipe,
            "rename_recipe": self._rename_recipe,
            "delete_recipe": self._delete_recipe,
            "list_clients": self._list_clients,
            "connect_client": self._connect_client,
            "disconnect_client": self._disconnect_client,
            "reopen_draft": self._reopen_draft,
        }
        # These send progress lines while they work.
        self._streaming: dict[
            str, Callable[[dict[str, Any], Runner], dict[str, Any]]
        ] = {
            "generate": self._generate,
            "resume": self._resume,
        }

    # --- one line in, lines out ---------------------------------------------------

    def handle_line(self, line: str, emit: Emit | None = None) -> list[dict[str, Any]]:
        try:
            message = json.loads(line)
        except (json.JSONDecodeError, RecursionError):
            return [_error(None, _invalid("not valid JSON"))]
        return self.handle(message, emit)

    def handle(self, message: Any, emit: Emit | None = None) -> list[dict[str, Any]]:
        """Answer one request.

        With `emit`, progress lines are passed on at once and only the final line is
        returned. Without it, all lines are returned in order.
        """
        events: list[dict[str, Any]] = []
        sink: Emit = emit if emit is not None else events.append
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
            streaming = self._streaming.get(kind)
            handler = self._handlers.get(kind)
            if streaming is not None:
                runner = self._runner(request_id, sink)
                data = streaming(message, runner)
            elif handler is not None:
                data = handler(message)
            else:
                raise _invalid("unknown type", type=kind[:50])
        except RibError as error:
            return [*events, _error(request_id, error)]
        except Exception as error:  # noqa: BLE001 - last line of defence, never leak details
            print(f"internal error: {type(error).__name__}", file=sys.stderr)
            return [
                *events,
                _error(
                    request_id, RibError("internal_error", text("error.internal_error"))
                ),
            ]
        return [
            *events,
            {
                "v": PROTOCOL_VERSION,
                "id": request_id,
                "type": "result",
                "ok": True,
                **data,
            },
        ]

    # --- helpers --------------------------------------------------------------------

    def _settings(self) -> dict[str, Any]:
        return load_settings(self.settings_path)

    def _system_environment(self, settings: dict[str, Any]) -> Environment:
        return system_environment(settings, self.recipes)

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
        env = self.env_factory(settings)
        options = catalog.options_for_app(
            settings, env.template_revision(), self.recipes.presets()
        )
        os_name = getattr(env, "os_name", None) or osenv.detect()
        terminal = env.resolve("warp")
        return {
            **options,
            "platform": os_name,
            "app_labels": osenv.app_labels(os_name, terminal, env.resolve("editor")),
        }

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

    def _reopen_draft(self, message: dict[str, Any]) -> dict[str, Any]:
        return self.store.reopen(self._field(message, "draft_id", str))

    def _update_draft(self, message: dict[str, Any]) -> dict[str, Any]:
        if "draft_id" not in message:  # a new draft made in the app
            if "base_revision" in message:
                raise _invalid("base_revision needs a draft_id", field="base_revision")
            return self.store.create_from_app(message.get("draft"))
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
        return {
            "target_dir": display_path(result.path),
            "status": result.state,
            "creates_parent": result.creates_parent,
            "reason": result.reason,
        }

    def _list_recipes(self, message: dict[str, Any]) -> dict[str, Any]:
        revision = self.env_factory(self._settings()).template_revision()
        return {"recipes": self.recipes.listing(revision)}

    def _save_recipe(self, message: dict[str, Any]) -> dict[str, Any]:
        draft_id = self._field(message, "draft_id", str)
        name = self._field(message, "name", str)
        description = message.get("description", "")
        draft = self.store.get(draft_id)["draft"]
        revision = self.env_factory(self._settings()).template_revision()
        return self.recipes.save(name, description, draft, revision)

    def _rename_recipe(self, message: dict[str, Any]) -> dict[str, Any]:
        return self.recipes.rename(
            self._field(message, "recipe_id", str),
            self._field(message, "name", str),
            message.get("description", ""),
        )

    def _delete_recipe(self, message: dict[str, Any]) -> dict[str, Any]:
        return self.recipes.delete(self._field(message, "recipe_id", str))

    def _list_clients(self, message: dict[str, Any]) -> dict[str, Any]:
        return self.clients.listing()

    def _connect_client(self, message: dict[str, Any]) -> dict[str, Any]:
        return self.clients.connect(self._field(message, "client_id", str))

    def _disconnect_client(self, message: dict[str, Any]) -> dict[str, Any]:
        return self.clients.disconnect(self._field(message, "client_id", str))

    def _runner(self, request_id: Any, emit: Emit) -> Runner:
        settings = self._settings()
        return Runner(
            store=self.store,
            tools=self.tools,
            env=self.env_factory(settings),
            settings=settings,
            emit=emit,
            request_id=request_id,
            template_dir=self.template_dir,
        )

    def _generate(self, message: dict[str, Any], runner: Runner) -> dict[str, Any]:
        draft_id = self._field(message, "draft_id", str)
        target_dir = self._field(message, "target_dir", str)
        return runner.generate(draft_id, target_dir)

    def _resume(self, message: dict[str, Any], runner: Runner) -> dict[str, Any]:
        hub_user = message.get("docker_hub_user")
        targets = message.get("docker_push")
        for field, value, kind in (
            ("docker_hub_user", hub_user, str),
            ("docker_push", targets, list),
        ):
            if value is not None and not isinstance(value, kind):
                raise RibError(
                    "invalid_request", text("error.invalid_request"), {"field": field}
                )
        return runner.resume(
            self._field(message, "draft_id", str),
            docker_hub_user=hub_user,
            docker_push=targets,
        )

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

    def write(reply: dict[str, Any]) -> None:
        stdout.write(json.dumps(reply, ensure_ascii=False) + "\n")
        stdout.flush()

    while (line := _read_line(stdin)) is not None:
        if line == "":
            replies = [_error(None, _invalid("line too long", limit=MAX_LINE_BYTES))]
        elif line.strip() == "":
            continue
        else:
            replies = engine.handle_line(line, emit=write)
        for reply in replies:
            write(reply)
