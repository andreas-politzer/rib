"""The engine's line protocol for the app (docs/contract.md, part B).

One JSON object per line on stdin, one or more JSON lines back on stdout. Every line has
`v` (version, 1) and `id`. `generate` and `resume` first send `progress` and `output`
lines while they work, then one `result`. Nothing here keeps a server running: the app
starts `rib engine` and talks to it through the pipes.
"""

from __future__ import annotations

import hashlib
import json
import sys
from collections.abc import Callable, Generator
from contextlib import contextmanager
from pathlib import Path
from typing import Any, TextIO

from . import catalog, osenv, suggest
from .backends import BACKENDS
from .check import Environment, check_draft, check_target, display_path
from .clients import ClientBook
from .docker_publish import docker_preview, hub_page_urls, push_docker_project
from .draft import validate_draft
from .errors import RibError
from .manifest import rib_version
from .merge import merge_into_default, merge_preview
from .messages import text
from .names import derive_names
from .oslock import exclusive
from .projectcheck import check_project
from .projects import (
    ProjectBook,
    checked_apps,
    open_apps,
    project_draft,
    project_status,
    read_project_manifest,
    remember_created,
)
from .proposals import ProposalBook
from .proposals import view as proposal_view
from .publish import (
    commit_preview,
    commit_project,
    create_github_repo,
    github_preview,
    push_preview,
    push_project,
    unlink_remote,
)
from .pullrequest import create_pull_request, pr_preview
from .recipes import RecipeBook
from .refit import (
    add_to_project,
    addition_preview,
    template_diff,
    update_available,
    update_from_template,
    update_preview,
)
from .render import DEFAULT_TEMPLATE_DIR, render_fingerprint
from .retrofit import retrofit_preview, retrofit_project
from .runner import Runner
from .settings import (
    default_drafts_dir,
    default_recipes_dir,
    default_settings_path,
    load_settings,
    save_settings,
)
from .state import (
    HUB_LINKS,
    load_dismissed_update,
    load_last_parent,
    save_dismissed_update,
    save_last_parent,
    set_links,
)
from .store import DraftStore
from .system import SystemEnvironment, template_revision
from .tools import SubprocessTools, Tools
from .trash import Trasher, delete_preview, system_trash, trash_project
from .update import Fetcher, check_update, fetch_release, normalized
from .workstates import cleanup_branch, list_branches, switch_branch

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


def _branch_of(message: dict[str, Any]) -> str | None:
    branch = message.get("branch")
    return branch if isinstance(branch, str) and branch else None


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
        home: Path | None = None,
        trasher: Trasher | None = None,
        update_fetcher: Fetcher | None = None,
        version: Callable[[], str | None] | None = None,
    ) -> None:
        self.settings_path = settings_path or default_settings_path()
        self.state_path = self.settings_path.with_name("state.yaml")
        self.recipes = recipes or RecipeBook(default_recipes_dir())
        self.store = store or DraftStore(
            default_drafts_dir(),
            catalog_ids=set(catalog.catalog_kinds()),
            preset_ids=self.recipes.ids,
        )
        self.proposals = ProposalBook(self.store.root.parent / "proposals")
        self.env_factory: EnvFactory = env_factory or self._system_environment
        self.tools = tools or SubprocessTools()
        self.template_dir = template_dir
        self.clients = clients or ClientBook(self.tools)
        self.home = home or Path.home()
        self.trasher: Trasher = trasher or system_trash
        self.update_fetcher: Fetcher = update_fetcher or fetch_release
        self.version: Callable[[], str | None] = version or rib_version
        self._handlers: dict[str, Callable[[dict[str, Any]], dict[str, Any]]] = {
            "get_options": self._get_options,
            "get_settings": self._get_settings,
            "save_settings": self._save_settings,
            "list_inbox": self._list_inbox,
            "get_draft": self._get_draft,
            "update_draft": self._update_draft,
            "discard_draft": self._discard_draft,
            "get_proposal": self._get_proposal,
            "confirm_proposal": self._confirm_proposal,
            "discard_proposal": self._discard_proposal,
            "derive_names": self._derive_names,
            "check_target": self._check_target,
            "check_draft": self._check_draft,
            "suggest_packages": self._suggest_packages,
            "list_recipes": self._list_recipes,
            "save_recipe": self._save_recipe,
            "save_project_as_recipe": self._save_project_as_recipe,
            "rename_recipe": self._rename_recipe,
            "delete_recipe": self._delete_recipe,
            "list_clients": self._list_clients,
            "connect_client": self._connect_client,
            "disconnect_client": self._disconnect_client,
            "reopen_draft": self._reopen_draft,
            "list_projects": self._list_projects,
            "get_project_status": self._get_project_status,
            "open_project": self._open_project,
            "project_as_draft": self._project_as_draft,
            "add_project": self._add_project,
            "hide_project": self._hide_project,
            "remove_project": self._remove_project,
            "project_delete_preview": self._project_delete_preview,
            "delete_project": self._delete_project,
            "check_update": self._check_update,
            "dismiss_update": self._dismiss_update,
            "project_template_diff": self._project_template_diff,
            "project_update_check": self._project_update_check,
            "project_addition_preview": self._project_addition_preview,
            "project_update_preview": self._project_update_preview,
            "project_retrofit_preview": self._project_retrofit_preview,
            "project_commit_preview": self._project_commit_preview,
            "project_push_preview": self._project_push_preview,
            "project_github_preview": self._project_github_preview,
            "project_pr_preview": self._project_pr_preview,
            "project_merge_preview": self._project_merge_preview,
            "list_branches": self._list_branches,
            "switch_branch": self._switch_branch,
            "cleanup_branch": self._cleanup_branch,
            "project_docker_preview": self._project_docker_preview,
            "unlink_remote": self._unlink_remote,
            "unlink_docker_hub": self._unlink_docker_hub,
        }
        # These send progress lines too, but do not need a runner.
        self._emitting: dict[
            str, Callable[[dict[str, Any], Emit, Any], dict[str, Any]]
        ] = {
            "add_to_project": self._add_to_project,
            "update_from_template": self._update_from_template,
            "retrofit_project": self._retrofit_project,
            "check_project": self._check_project,
            "commit_project": self._commit_project,
            "push_project": self._push_project,
            "push_docker_project": self._push_docker_project,
            "create_github_repo": self._create_github_repo,
            "create_pull_request": self._create_pull_request,
            "merge_into_default": self._merge_into_default,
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
            emitting = self._emitting.get(kind)
            handler = self._handlers.get(kind)
            if emitting is not None:
                data = emitting(message, sink, request_id)
            elif streaming is not None:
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

    def environment(self) -> Environment:
        return self.env_factory(self._settings())

    def next_target(self, folder_name: str) -> str:
        """Where the app would offer to create a project of this folder name."""
        parent = self._start_folder(self._settings()).rstrip("/\\")
        return f"{parent}/{folder_name}"

    def generate_project(self, draft_id: str, target_dir: str) -> dict[str, Any]:
        """A run without anyone listening (a card in the chat)."""
        message = {"draft_id": draft_id, "target_dir": target_dir}
        return self._generate(message, self._runner("card", lambda line: None))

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
            {**settings, "project_root": self._start_folder(settings)},
            env.template_revision(),
            self.recipes.presets(),
        )
        os_name = getattr(env, "os_name", None) or osenv.detect()
        return {
            **options,
            "platform": os_name,
            "app_labels": self.app_labels(),
        }

    def app_labels(self) -> dict[str, str]:
        """The names of the programs "open afterwards" would open here."""
        env = self.environment()
        os_name = getattr(env, "os_name", None) or osenv.detect()
        return osenv.app_labels(os_name, env.resolve("warp"), env.resolve("editor"))

    def _start_folder(self, settings: dict[str, Any]) -> str:
        """The folder offered for the next project: the one used last, if it still
        exists and lies inside the project root, otherwise the project root."""
        root = Path(settings["project_root"]).expanduser()
        remembered = load_last_parent(self.state_path)
        if remembered:
            parent = Path(remembered).expanduser()
            try:
                inside = parent.is_dir() and (
                    parent.resolve() == root.resolve()
                    or parent.resolve().is_relative_to(root.resolve())
                )
            except OSError:
                inside = False
            if inside:
                return display_path(parent.resolve())
        return settings["project_root"]

    def _check_update(self, message: dict[str, Any]) -> dict[str, Any]:
        manual = message.get("manual", False)
        if not isinstance(manual, bool):
            raise _invalid("manual has the wrong type", field="manual")
        current = self.version()
        if not manual and not self._settings()["check_updates"]:
            return check_update(None, self.update_fetcher, None)
        return check_update(
            current, self.update_fetcher, load_dismissed_update(self.state_path)
        )

    def _dismiss_update(self, message: dict[str, Any]) -> dict[str, Any]:
        version = normalized(self._field(message, "version", str))
        if version is None:
            raise _invalid("version is not a release number", field="version")
        save_dismissed_update(self.state_path, version)
        return {"dismissed": True, "version": version}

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
        return {
            "drafts": self.store.list_inbox(),
            "proposals": self.proposals.list(),
        }

    def _proposal(self, message: dict[str, Any]) -> dict[str, Any]:
        record = self.proposals.get(self._field(message, "proposal_id", str))
        if record is None:
            raise RibError("proposal_gone", "This proposal is no longer there.")
        return record

    def _get_proposal(self, message: dict[str, Any]) -> dict[str, Any]:
        return proposal_view(self._proposal(message))

    def _confirm_proposal(self, message: dict[str, Any]) -> dict[str, Any]:
        """The user's click in the inbox: the same run as a click on the card."""
        from .cardrun import spawn  # cardrun imports the engine

        record = self._proposal(message)
        public = record["changes"].get("visibility") == "public"
        if public and message.get("confirm_public") is not True:
            raise RibError("confirm_public_needed", "Not ticked in the inbox.")
        self.proposals.claim_in_app(record["proposal_id"])
        spawn(self, record["proposal_id"])
        return self._get_proposal(message)

    def _discard_proposal(self, message: dict[str, Any]) -> dict[str, Any]:
        self.proposals.discard(self._field(message, "proposal_id", str))
        return {"ok": True}

    def _get_draft(self, message: dict[str, Any]) -> dict[str, Any]:
        return self.store.get(self._field(message, "draft_id", str))

    def _reopen_draft(self, message: dict[str, Any]) -> dict[str, Any]:
        draft_id = self._field(message, "draft_id", str)
        draft = self.store.get(draft_id)["draft"]
        return self.store.reopen(
            draft_id, rendered_fingerprint=render_fingerprint(draft)
        )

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

    def _save_project_as_recipe(self, message: dict[str, Any]) -> dict[str, Any]:
        """A recipe from the equipment of a listed project: what its manifest holds,
        checked like any draft. Nothing in the project changes."""
        folder, manifest = self._projects().readable(self._field(message, "path", str))
        equipment = project_draft(manifest, folder)["draft"]
        draft = validate_draft(
            {**equipment, "project_name": "rib-setup"},
            catalog_ids=catalog.catalog_kinds(),
        )
        revision = self.env_factory(self._settings()).template_revision()
        return self.recipes.save(
            self._field(message, "name", str),
            message.get("description", ""),
            draft,
            revision,
        )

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

    def project_book(self) -> ProjectBook:
        """The project list, for the MCP server."""
        return self._projects()

    def _projects(self, settings: dict[str, Any] | None = None) -> ProjectBook:
        settings = settings or self._settings()
        root = Path(settings["project_root"]).expanduser()
        return ProjectBook(
            self.state_path, root, lambda: template_revision(self.template_dir)
        )

    def _list_projects(self, message: dict[str, Any]) -> dict[str, Any]:
        return {"projects": self._projects().listing()}

    def _get_project_status(self, message: dict[str, Any]) -> dict[str, Any]:
        entry = self._projects().find(self._field(message, "path", str))
        return project_status(self.tools, Path(entry["path"]))

    def _open_project(self, message: dict[str, Any]) -> dict[str, Any]:
        settings = self._settings()
        entry = self._projects(settings).find(self._field(message, "path", str))
        apps = checked_apps(message.get("apps"), settings["default_apps"])
        env = self.env_factory(settings)
        os_name = getattr(env, "os_name", None) or osenv.detect()
        return open_apps(self.tools, env, os_name, Path(entry["path"]), apps)

    def _project_as_draft(self, message: dict[str, Any]) -> dict[str, Any]:
        return self._projects().restart_draft(self._field(message, "path", str))

    def _add_project(self, message: dict[str, Any]) -> dict[str, Any]:
        return self._projects().add(self._field(message, "path", str))

    def _hide_project(self, message: dict[str, Any]) -> dict[str, Any]:
        return self._projects().hide(
            self._field(message, "path", str), self._field(message, "hidden", bool)
        )

    def _remove_project(self, message: dict[str, Any]) -> dict[str, Any]:
        return self._projects().remove(self._field(message, "path", str))

    def _protected_folders(self, settings: dict[str, Any]) -> list[Path]:
        """Folders a project delete must never touch or contain."""
        return [
            Path(settings["project_root"]).expanduser(),
            self.settings_path.parent,
            self.state_path.parent,
            self.template_dir,
        ]

    def _project_delete_preview(self, message: dict[str, Any]) -> dict[str, Any]:
        settings = self._settings()
        return delete_preview(
            self._projects(settings),
            self.tools,
            self._field(message, "path", str),
            self.home,
            self._protected_folders(settings),
        )

    def _delete_project(self, message: dict[str, Any]) -> dict[str, Any]:
        settings = self._settings()
        return trash_project(
            self._projects(settings),
            self._field(message, "path", str),
            message.get("confirm_name"),
            self.home,
            self._protected_folders(settings),
            self.trasher,
        )

    def _project_template_diff(self, message: dict[str, Any]) -> dict[str, Any]:
        folder, manifest = self._projects().readable(self._field(message, "path", str))
        return template_diff(self.template_dir, folder, manifest)

    def _project_update_check(self, message: dict[str, Any]) -> dict[str, Any]:
        folder, manifest = self._projects().readable(self._field(message, "path", str))
        return {"available": update_available(self.template_dir, folder, manifest)}

    @staticmethod
    def _optional_flag(message: dict[str, Any], name: str, default: bool) -> bool:
        value = message.get(name, default)
        if not isinstance(value, bool):
            raise _invalid(f"{name} must be true or false", field=name)
        return value

    def _project_addition_preview(self, message: dict[str, Any]) -> dict[str, Any]:
        folder, manifest = self._projects().readable(self._field(message, "path", str))
        return addition_preview(
            self.tools,
            self.template_dir,
            folder,
            manifest,
            message.get("options"),
            without_git=self._optional_flag(message, "without_git", False),
        )

    def _project_retrofit_preview(self, message: dict[str, Any]) -> dict[str, Any]:
        folder, manifest = self._projects().readable(self._field(message, "path", str))
        return retrofit_preview(
            self.tools,
            self.template_dir,
            folder,
            manifest,
            message.get("changes"),
            self.env_factory(self._settings()),
        )

    def _retrofit_project(
        self, message: dict[str, Any], emit: Emit, request_id: Any
    ) -> dict[str, Any]:
        return self.run_retrofit(
            self._field(message, "path", str),
            message.get("changes"),
            run_checks=self._optional_flag(message, "run_checks", True),
            emit=emit,
            request_id=request_id,
        )

    @contextmanager
    def project_lock(self, path: str) -> Generator[None]:
        """One change per project at a time, whether the app or a card asks."""
        name = hashlib.sha256(path.encode("utf-8", "surrogatepass")).hexdigest()[:16]
        with exclusive(self.proposals.root / "locks" / name):
            yield

    def listed_folder(self, path: str) -> Path:
        return self._listed_folder({"path": path})

    def run_retrofit(
        self,
        path: str,
        changes: Any,
        *,
        run_checks: bool,
        emit: Emit,
        request_id: Any,
        before: Callable[[], None] | None = None,
    ) -> dict[str, Any]:
        """`retrofit_project` with one run per project at a time: the app and a card
        in a chat must not work in the same folder. `before` runs under that lock."""
        with self.project_lock(path):
            if before is not None:
                before()
            folder, manifest = self._projects().readable(path)
            return retrofit_project(
                self.tools,
                self.template_dir,
                folder,
                manifest,
                changes,
                self.env_factory(self._settings()),
                run_checks=run_checks,
                emit=emit,
                request_id=request_id,
            )

    def _check_project(
        self, message: dict[str, Any], emit: Emit, request_id: Any
    ) -> dict[str, Any]:
        folder, manifest = self.readable_project(self._field(message, "path", str))
        return check_project(
            self.tools, folder, manifest, emit=emit, request_id=request_id
        )

    def readable_project(self, path: str) -> tuple[Path, dict[str, Any]]:
        """Folder and manifest of a listed Rib project."""
        return self._projects().readable(path)

    def check_for_card(self, path: str) -> dict[str, Any]:
        """The checks of a project, with the last lines of each failed one."""
        folder, manifest = self.readable_project(path)
        return check_project(
            self.tools,
            folder,
            manifest,
            emit=lambda line: None,
            request_id="card",
            keep_tail=True,
        )

    def _project_update_preview(self, message: dict[str, Any]) -> dict[str, Any]:
        folder, manifest = self._projects().readable(self._field(message, "path", str))
        return update_preview(
            self.tools, self.template_dir, folder, manifest, message.get("files")
        )

    def _listed_folder(self, message: dict[str, Any]) -> Path:
        return Path(self._projects().find(self._field(message, "path", str))["path"])

    def _project_commit_preview(self, message: dict[str, Any]) -> dict[str, Any]:
        return commit_preview(self.tools, self._listed_folder(message))

    def _commit_project(
        self, message: dict[str, Any], emit: Emit, request_id: Any
    ) -> dict[str, Any]:
        folder = self._listed_folder(message)
        with self.project_lock(str(message.get("path"))):
            return commit_project(
                self.tools,
                folder,
                message.get("files"),
                message.get("message"),
                emit=emit,
                request_id=request_id,
            )

    def _project_push_preview(self, message: dict[str, Any]) -> dict[str, Any]:
        return push_preview(self.tools, self._listed_folder(message))

    def _push_project(
        self, message: dict[str, Any], emit: Emit, request_id: Any
    ) -> dict[str, Any]:
        folder = self._listed_folder(message)
        with self.project_lock(str(message.get("path"))):
            return push_project(self.tools, folder, emit=emit, request_id=request_id)

    def _unlink_remote(self, message: dict[str, Any]) -> dict[str, Any]:
        return unlink_remote(self.tools, self._listed_folder(message))

    def _project_docker_preview(self, message: dict[str, Any]) -> dict[str, Any]:
        folder, manifest = self._projects().readable(self._field(message, "path", str))
        return docker_preview(folder, manifest, self.env_factory(self._settings()))

    def _push_docker_project(
        self, message: dict[str, Any], emit: Emit, request_id: Any
    ) -> dict[str, Any]:
        folder, manifest = self._projects().readable(self._field(message, "path", str))
        with self.project_lock(str(folder)):
            result = push_docker_project(
                self.tools,
                folder,
                manifest,
                self.env_factory(self._settings()),
                message.get("docker_hub_user"),
                emit=emit,
                request_id=request_id,
            )
        self.remember_hub_links(folder, result.get("image_refs"))
        return result

    def _unlink_docker_hub(self, message: dict[str, Any]) -> dict[str, Any]:
        entry = self._projects().find(self._field(message, "path", str))
        self._projects().forget_hub_links(entry["path"])
        return {"unlinked": True}

    def _project_github_preview(self, message: dict[str, Any]) -> dict[str, Any]:
        folder = self._listed_folder(message)
        return github_preview(self.tools, folder, read_project_manifest(folder)[1])

    def _create_github_repo(
        self, message: dict[str, Any], emit: Emit, request_id: Any
    ) -> dict[str, Any]:
        folder = self._listed_folder(message)
        with self.project_lock(str(folder)):
            return create_github_repo(
                self.tools,
                folder,
                read_project_manifest(folder)[1],
                message,
                emit=emit,
                request_id=request_id,
            )

    def _project_merge_preview(self, message: dict[str, Any]) -> dict[str, Any]:
        return merge_preview(
            self.tools, self._listed_folder(message), _branch_of(message)
        )

    def _merge_into_default(
        self, message: dict[str, Any], emit: Emit, request_id: Any
    ) -> dict[str, Any]:
        folder = self._listed_folder(message)
        with self.project_lock(str(folder)):
            return merge_into_default(
                self.tools,
                folder,
                _branch_of(message),
                emit=emit,
                request_id=request_id,
            )

    def _list_branches(self, message: dict[str, Any]) -> dict[str, Any]:
        return list_branches(self.tools, self._listed_folder(message))

    def _switch_branch(self, message: dict[str, Any]) -> dict[str, Any]:
        folder = self._listed_folder(message)
        return switch_branch(self.tools, folder, message.get("branch"))

    def _cleanup_branch(self, message: dict[str, Any]) -> dict[str, Any]:
        folder = self._listed_folder(message)
        return cleanup_branch(self.tools, folder, message.get("branch"))

    def _project_pr_preview(self, message: dict[str, Any]) -> dict[str, Any]:
        return pr_preview(self.tools, self._listed_folder(message))

    def _create_pull_request(
        self, message: dict[str, Any], emit: Emit, request_id: Any
    ) -> dict[str, Any]:
        folder = self._listed_folder(message)
        with self.project_lock(str(folder)):
            return create_pull_request(
                self.tools, folder, message, emit=emit, request_id=request_id
            )

    def _update_from_template(
        self, message: dict[str, Any], emit: Emit, request_id: Any
    ) -> dict[str, Any]:
        folder, manifest = self._projects().readable(self._field(message, "path", str))
        return update_from_template(
            self.tools,
            self.template_dir,
            folder,
            manifest,
            message.get("files"),
            run_checks=self._optional_flag(message, "run_checks", True),
            emit=emit,
            request_id=request_id,
        )

    def _add_to_project(
        self, message: dict[str, Any], emit: Emit, request_id: Any
    ) -> dict[str, Any]:
        folder, manifest = self._projects().readable(self._field(message, "path", str))
        return add_to_project(
            self.tools,
            self.template_dir,
            folder,
            manifest,
            message.get("options"),
            without_git=self._optional_flag(message, "without_git", False),
            run_checks=self._optional_flag(message, "run_checks", True),
            emit=emit,
            request_id=request_id,
        )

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
        result = runner.generate(draft_id, target_dir)
        if result.get("ok"):
            save_last_parent(
                self.state_path, Path(target_dir).expanduser().resolve().parent
            )
        self._remember_project(result)
        return result

    def _remember_project(self, result: dict[str, Any]) -> None:
        """A finished project stays in "My projects", wherever it lies."""
        path = result.get("project_path")
        if result.get("ok") and isinstance(path, str):
            remember_created(self.state_path, Path(path).expanduser())
            self.remember_hub_links(Path(path).expanduser(), result.get("image_refs"))

    def remember_hub_links(self, folder: Path, references: Any) -> None:
        """After a successful push to Docker Hub: keep the public pages of the images,
        locally, for the link on the card. Nothing else about the upload is kept."""
        urls = hub_page_urls(references)
        if not urls:
            return
        try:
            resolved = folder.resolve()
        except OSError:
            return
        set_links(self.state_path, HUB_LINKS, str(resolved), urls)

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
        result = runner.resume(
            self._field(message, "draft_id", str),
            docker_hub_user=hub_user,
            docker_push=targets,
        )
        self._remember_project(result)
        return result

    def _suggest_packages(self, message: dict[str, Any]) -> dict[str, Any]:
        prefix = self._field(message, "prefix", str)
        if len(prefix) > 100:
            raise _invalid("prefix is too long", field="prefix")
        language = message.get("ecosystem", "python")
        if language not in BACKENDS:
            raise _invalid("unknown ecosystem", field="ecosystem")
        return {"suggestions": suggest.complete(prefix, language=language)}

    def _check_draft(self, message: dict[str, Any]) -> dict[str, Any]:
        target_dir = self._field(message, "target_dir", str)
        env = self.env_factory(self._settings())
        continue_from = None
        draft_id = message.get("draft_id")
        if isinstance(draft_id, str):
            try:
                continue_from = self.store.get_continuation(draft_id)
            except RibError:
                continue_from = None
        return check_draft(message.get("draft"), target_dir, env, continue_from)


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
