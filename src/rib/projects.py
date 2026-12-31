"""My projects: find the projects Rib made, read their state, start them again
(docs/contract.md, section 5.6).

This module reads and starts programs. It never changes a file inside a project. What
it remembers goes to `state.yaml` (see `state.py`), never to the settings.
"""

from __future__ import annotations

import json
import os
import re
import time
import tomllib
import unicodedata
from collections.abc import Callable
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from . import catalog, cheatsheet, osenv
from .backends import addon_backend, backend_of
from .check import display_path
from .draft import (
    ADDONS,
    APPS,
    DEFAULT_FRONTEND_FRAMEWORK,
    ECOSYSTEMS,
    FRONTEND_ADDONS,
    FRONTEND_FRAMEWORKS,
    FRONTEND_PACKAGES,
    MAX_ACTIVE_EXTRA,
    validate_draft,
)
from .errors import RibError
from .manifest import MANIFEST_PATH, SCHEMA_VERSION
from .messages import text
from .packages import belongs
from .runner import OPEN_ORDER
from .state import (
    ADDED_PROJECTS,
    HIDDEN_PROJECTS,
    HUB_LINKS,
    KNOWN_PROJECTS,
    drop_links,
    load_links,
    load_paths,
    remember_path,
    save_paths,
)
from .tools import Tools
from .tools import which as find_program

MAX_MANIFEST_BYTES = 1_000_000
MAX_PATH_CHARS = 4096
# `git` is asked at most three times for one card, and all together for 5 seconds.
GIT_BUDGET_SECONDS = 5.0
SKIPPED_NAMES = frozenset({"node_modules"})
TEMPLATE_FLAGS = (
    "ci",
    "dockerfile",
    "agents_md",
    "precommit",
    "dependabot",
    "postgres",
    "sqlite",
)
_OWNER = re.compile(r"^[A-Za-z0-9][A-Za-z0-9-]{0,38}$")
_REPO = re.compile(r"^[A-Za-z0-9._-]{1,100}$")
_SCP_LIKE = re.compile(r"^git@([^:/]+):(.+)$")

Clock = Callable[[], float]


def _resolve(path: Path) -> Path | None:
    try:
        return path.resolve()
    except (OSError, RuntimeError, ValueError):
        return None


def _key(path: Path) -> str:
    """What makes two paths the same folder (case does not count on Windows)."""
    return os.path.normcase(str(path))


def _is_plain_manifest(folder: Path) -> bool:
    """The manifest is a regular file and neither it nor `.rib` is a link: a cloned
    repository could point a link at a file outside the project."""
    try:
        return not (
            (folder / MANIFEST_PATH.parent).is_symlink()
            or (folder / MANIFEST_PATH).is_symlink()
        )
    except OSError:
        return False


def _has_manifest(folder: Path) -> bool:
    try:
        return _is_plain_manifest(folder) and (folder / MANIFEST_PATH).is_file()
    except OSError:
        return False


def _has_git(folder: Path) -> bool:
    """A Git repository sits in the folder itself: `.git` is a folder, or a file (a
    worktree or submodule), and not a link."""
    git = folder / ".git"
    try:
        return not git.is_symlink() and (git.is_dir() or git.is_file())
    except OSError:
        return False


def _listable(folder: Path) -> bool:
    """A project made with Rib, or any other Git project the user added."""
    return _has_manifest(folder) or _has_git(folder)


def _is_dir(folder: Path) -> bool:
    try:
        return folder.is_dir()
    except OSError:
        return False


def _not_found(path: Any) -> RibError:
    shown = path[:200] if isinstance(path, str) else ""
    return RibError(
        "project_not_found", text("error.project_not_found"), {"path": shown}
    )


def _not_a_project(
    reason: str, text_key: str = "error.not_a_rib_project", **details: Any
) -> RibError:
    return RibError(
        "not_a_rib_project",
        text(text_key),
        {"reason": reason, **details},
    )


# --- the manifest, read for the list -----------------------------------------------


def _string_list(value: Any) -> list[str] | None:
    if isinstance(value, list) and all(isinstance(item, str) for item in value):
        return value
    return None


MAX_NAME_CHARS = 100
MAX_DESCRIPTION_CHARS = 350


def _display_name(name: str) -> str:
    """The project name as the list shows it: control, format and line-break characters
    (for example right-to-left marks) are dropped, white space is trimmed."""
    kept = "".join(
        char
        for char in name
        if unicodedata.category(char) not in {"Cc", "Cf", "Zl", "Zp"}
    )
    return kept.strip()[:MAX_NAME_CHARS]


def _display_text(value: Any, limit: int) -> str:
    """A free text of the manifest as the list shows it: only text, one line (line
    and paragraph breaks and tabs become spaces), no other control or format characters, cut at
    `limit`. Anything that is not a text gives an empty text."""
    if not isinstance(value, str):
        return ""
    spaced = "".join(
        " " if char in "\r\n\t" or unicodedata.category(char) in {"Zl", "Zp"} else char
        for char in value
    )
    kept = "".join(
        char
        for char in spaced
        if unicodedata.category(char) not in {"Cc", "Cf", "Zl", "Zp"}
    )
    return " ".join(kept.split())[:limit]


# The options `add_to_project` can switch on later (docs/contract.md, section 5.8).
EXTRAS = ("ci", "dockerfile", "agents_md", "dependabot")
# Options that `retrofit_project` can switch on: the files of `EXTRAS` plus one that also
# needs a package and a Git hook, and one that needs a driver (docs/contract.md, 5.18).
RETROFIT_OPTIONS = (*EXTRAS, "precommit", "postgres", "sqlite")


def _describe(data: dict[str, Any]) -> dict[str, Any] | None:
    """The fields of the list from a manifest, or None if one has the wrong type."""
    options = data.get("options")
    if not isinstance(options, dict) or not isinstance(data.get("files"), dict):
        return None
    name = options.get("project_name")
    ecosystems = _string_list(options.get("ecosystems", ["python"]))
    template = options.get("template_options", {})
    rib_version = data.get("rib_version")
    if (
        not isinstance(name, str)
        or not name.strip()
        or ecosystems is None
        or not isinstance(template, dict)
        or not (rib_version is None or isinstance(rib_version, str))
    ):
        return None
    addons = _string_list(template.get("addons", []))
    frontend_addons = _string_list(template.get("frontend_addons", []))
    extras = [name for name in RETROFIT_OPTIONS if template.get(name) is True]
    framework = template.get("frontend_framework")
    if addons is None or frontend_addons is None:
        return None
    if not (framework is None or isinstance(framework, str)):
        return None
    name = _display_name(name)
    if not name:
        return None
    return {
        "name": name,
        "ecosystems": ecosystems,
        "frontend_framework": framework if "frontend" in ecosystems else None,
        "addons": addons,
        "frontend_addons": frontend_addons,
        "extras": extras,
        "rib_version": rib_version,
        "description": _display_text(options.get("description"), MAX_DESCRIPTION_CHARS),
    }


def read_project_manifest(folder: Path) -> tuple[str, dict[str, Any] | None]:
    """`(manifest_state, manifest)`. The state is `ok`, `none` (no manifest at all: a
    project that was not made with Rib), `unreadable` or `newer_schema`; the manifest is
    only given with `ok`. The file is read, never run, and only up to 1 MB."""
    path = folder / MANIFEST_PATH
    if not _is_plain_manifest(folder):
        return "unreadable", None
    try:
        if not path.exists():
            return "none", None
    except OSError:
        return "unreadable", None
    try:
        if path.stat().st_size > MAX_MANIFEST_BYTES:
            return "unreadable", None
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError, RecursionError):
        return "unreadable", None
    if not isinstance(data, dict):
        return "unreadable", None
    version = data.get("schema_version")
    if isinstance(version, bool) or not isinstance(version, int) or version < 1:
        return "unreadable", None
    if version > SCHEMA_VERSION:
        return "newer_schema", None
    if _describe(data) is None:
        return "unreadable", None
    return "ok", data


def _template_changed(
    manifest: dict[str, Any] | None, current: str | None
) -> bool | None:
    """Has the template changed since the project was made? Two short hashes are
    compared, no file is rendered; None where one of them is not known."""
    if manifest is None or current is None:
        return None
    recorded = manifest.get("template_revision")
    if not isinstance(recorded, str) or not recorded:
        return None
    return recorded != current


def _created_at(folder: Path) -> int | None:
    """When the folder was made (Unix seconds), for sorting the list. None where the
    system does not say (Linux): a change date would move a project up after every
    update and is not offered instead."""
    try:
        info = folder.stat()
    except OSError:
        return None
    born = getattr(info, "st_birthtime", None)
    if born is None and os.name == "nt":
        born = info.st_ctime
    return int(born) if born else None


def _entry(
    folder: Path,
    source: str,
    hidden: bool,
    removable: bool,
    current_revision: str | None = None,
) -> dict[str, Any]:
    state, manifest = read_project_manifest(folder)
    info = _describe(manifest) if manifest is not None else None
    return {
        "path": str(folder),
        "display_path": display_path(folder),
        "name": _display_name(folder.name) or folder.name,
        "ecosystems": info["ecosystems"] if info else [],
        "frontend_framework": info["frontend_framework"] if info else None,
        "addons": info["addons"] if info else [],
        "frontend_addons": info["frontend_addons"] if info else [],
        "extras": info["extras"] if info else [],
        "rib_version": info["rib_version"] if info else None,
        "description": info["description"] if info else "",
        "manifest_state": state,
        "source": source,
        "hidden": hidden,
        "removable": removable,
        "template_changed": _template_changed(manifest, current_revision),
        "commands": cheatsheet.for_entry(folder, manifest, info),
        "created_at": _created_at(folder),
    }


# --- the list ----------------------------------------------------------------------


class ProjectBook:
    """The list for one request. It is built from the folders every time; only the three
    lists in `state.yaml` are kept."""

    def __init__(
        self,
        state_path: Path,
        project_root: Path,
        revision: Callable[[], str] | None = None,
    ) -> None:
        self.state_path = state_path
        self.project_root = project_root
        self.revision = revision

    def _stored(self, key: str) -> list[Path]:
        folders = []
        for item in load_paths(self.state_path, key):
            path = Path(item)
            if path.is_absolute():
                folders.append(path)
        return folders

    def _scan(self) -> list[Path]:
        root = _resolve(self.project_root)
        if root is None or not _is_dir(root):
            return []

        def children(folder: Path) -> list[Path]:
            try:
                names = sorted(folder.iterdir(), key=lambda item: item.name)
            except OSError:
                return []
            found = []
            for child in names:
                if child.name.startswith(".") or child.name in SKIPPED_NAMES:
                    continue
                if not _is_dir(child):
                    continue
                if child.is_symlink():
                    target = _resolve(child)
                    if target is None or not target.is_relative_to(root):
                        continue
                found.append(child)
            return found

        found: list[Path] = []
        for child in children(root):
            if _has_manifest(child):
                found.append(child)
                continue
            found.extend(grand for grand in children(child) if _has_manifest(grand))
        return found

    def _load(self) -> list[tuple[str, dict[str, Any]]]:
        sources: dict[str, tuple[Path, str]] = {}

        def put(folder: Path, source: str) -> None:
            resolved = _resolve(folder)
            if resolved is None or not _listable(resolved):
                return  # a drive that is not connected, or a folder that is gone
            sources.setdefault(_key(resolved), (resolved, source))

        for folder in self._stored(ADDED_PROJECTS):
            put(folder, "added")
        for folder in self._stored(KNOWN_PROJECTS):
            put(folder, "remembered")
        scanned: set[str] = set()
        for folder in self._scan():
            put(folder, "scan")
            if (resolved := _resolve(folder)) is not None:
                scanned.add(_key(resolved))
        hidden = {
            _key(resolved)
            for folder in self._stored(HIDDEN_PROJECTS)
            if (resolved := _resolve(folder)) is not None
        }
        current = self.revision() if self.revision is not None else None
        links = {
            _key(Path(project)): urls
            for project, urls in load_links(self.state_path, HUB_LINKS).items()
        }
        entries = [
            (
                key,
                {
                    **_entry(
                        folder, source, key in hidden, key not in scanned, current
                    ),
                    "docker_hub_urls": links.get(key, []),
                },
            )
            for key, (folder, source) in sources.items()
        ]
        entries.sort(key=lambda item: (item[1]["name"].casefold(), item[1]["path"]))
        return entries

    def listing(self) -> list[dict[str, Any]]:
        return [entry for _, entry in self._load()]

    def find(self, raw: Any) -> dict[str, Any]:
        """The entry for a path from `list_projects`. Anything else, including a folder
        that has been moved or deleted since, is `project_not_found`."""
        if (
            not isinstance(raw, str)
            or not raw
            or len(raw) > MAX_PATH_CHARS
            or "\0" in raw
            or not Path(raw).is_absolute()
        ):
            raise _not_found(raw)
        resolved = _resolve(Path(raw))
        if resolved is None:
            raise _not_found(raw)
        wanted = _key(resolved)
        for key, entry in self._load():
            if key == wanted:
                return entry
        raise _not_found(raw)

    def add(self, raw: str) -> dict[str, Any]:
        if not raw or len(raw) > MAX_PATH_CHARS or "\0" in raw:
            raise _not_a_project("path")
        try:
            path = Path(raw).expanduser()
        except RuntimeError:
            raise _not_a_project("path") from None
        if not path.is_absolute():
            raise _not_a_project("not_absolute")
        resolved = _resolve(path)
        if resolved is None or not _is_dir(resolved):
            raise _not_a_project("not_a_folder")
        if _has_manifest(resolved):
            if read_project_manifest(resolved)[0] == "unreadable":
                raise _not_a_project("manifest_unreadable")
        elif not _has_git(resolved) or read_project_manifest(resolved)[0] != "none":
            raise _not_a_project("no_manifest", text_key="project.not_a_git_folder")
        wanted = _key(resolved)
        if any(key == wanted for key, _ in self._load()):
            raise RibError(
                "project_already_listed",
                text("error.project_already_listed"),
                {"path": str(resolved)},
            )
        remember_path(self.state_path, ADDED_PROJECTS, str(resolved))
        return self.find(str(resolved))

    def hide(self, raw: Any, hidden: bool) -> dict[str, Any]:
        entry = self.find(raw)
        wanted = _key(Path(entry["path"]))
        kept = [
            str(folder)
            for folder in self._stored(HIDDEN_PROJECTS)
            if (resolved := _resolve(folder)) is None or _key(resolved) != wanted
        ]
        if hidden:
            kept.append(entry["path"])
        save_paths(self.state_path, HIDDEN_PROJECTS, kept)
        return self.find(entry["path"])

    def remove(self, raw: Any) -> dict[str, Any]:
        """`remove_project`: take a folder out of the three stored lists. The folder
        itself is never touched, and a folder the search finds would come straight back."""
        entry = self.find(raw)
        if not entry["removable"]:
            raise RibError(
                "not_removable",
                text("error.not_removable"),
                {"path": entry["path"]},
            )
        wanted = _key(Path(entry["path"]))
        for name in (ADDED_PROJECTS, KNOWN_PROJECTS, HIDDEN_PROJECTS):
            stored = self._stored(name)
            kept = [
                str(folder)
                for folder in stored
                if (resolved := _resolve(folder)) is None or _key(resolved) != wanted
            ]
            if len(kept) != len(stored):
                save_paths(self.state_path, name, kept)
        self.forget_hub_links(entry["path"])
        return {"removed": True}

    def reached_by_link(self, resolved_path: str) -> bool:
        """True if the folder is listed under a path with a link in it (the folder itself
        or any part above it). A link would make the folder that moves differ from the
        one the user sees."""
        wanted = _key(Path(resolved_path))
        listed = [
            *self._stored(ADDED_PROJECTS),
            *self._stored(KNOWN_PROJECTS),
            *self._scan(),
        ]
        for raw in listed:
            resolved = _resolve(raw)
            if resolved is None or _key(resolved) != wanted:
                continue
            if _key(Path(os.path.abspath(raw))) != wanted:
                return True
        return False

    def forget(self, resolved_path: str) -> None:
        """Take a folder out of all three stored lists (after it was moved away)."""
        wanted = _key(Path(resolved_path))
        for name in (ADDED_PROJECTS, KNOWN_PROJECTS, HIDDEN_PROJECTS):
            stored = self._stored(name)
            kept = [
                str(folder)
                for folder in stored
                if (resolved := _resolve(folder)) is None or _key(resolved) != wanted
            ]
            if len(kept) != len(stored):
                save_paths(self.state_path, name, kept)
        self.forget_hub_links(resolved_path)

    def forget_hub_links(self, project_path: str) -> bool:
        """Drop the remembered Docker Hub pages of one project (a local note only)."""
        wanted = _key(Path(project_path))
        return drop_links(
            self.state_path,
            HUB_LINKS,
            project_path,
            lambda name: _key(Path(name)) == wanted,
        )

    def restart_draft(self, raw: Any) -> dict[str, Any]:
        """`project_as_draft`: only a project with a readable manifest has one."""
        entry = self.find(raw)
        folder = Path(entry["path"])
        state, manifest = read_project_manifest(folder)
        if manifest is None:
            raise _not_a_project(f"manifest_{state}")
        return project_draft(manifest, folder)

    def readable(self, raw: Any) -> tuple[Path, dict[str, Any]]:
        """The folder and manifest of a listed project with a readable manifest."""
        entry = self.find(raw)
        folder = Path(entry["path"])
        state, manifest = read_project_manifest(folder)
        if manifest is None:
            raise _not_a_project(f"manifest_{state}")
        return folder, manifest


def remember_created(state_path: Path, folder: Path) -> None:
    """A project Rib has just made: keep it in the list wherever it lies."""
    resolved = _resolve(folder)
    if resolved is not None:
        remember_path(state_path, KNOWN_PROJECTS, str(resolved))


# --- git state of one card -----------------------------------------------------------


def github_url(raw: str) -> str | None:
    """`https://github.com/<owner>/<repo>` for a remote URL of GitHub, otherwise None.

    The host must be exactly `github.com`, the path exactly `<owner>/<repo>`. A user
    name, password, port, query and fragment are never carried over, so the result
    holds nothing that was in the URL besides the two names."""
    raw = raw.strip()
    if not raw or any(char.isspace() or ord(char) < 32 for char in raw):
        return None
    scp = _SCP_LIKE.match(raw)
    if scp is not None:
        host, path = scp.group(1), re.split(r"[?#]", scp.group(2))[0]
    else:
        try:
            parts = urlsplit(raw)
            port = parts.port
        except ValueError:
            return None
        if port is not None:
            return None
        allowed = {"https": None, "ssh": "git"}
        if parts.scheme not in allowed:
            return None
        if (
            allowed[parts.scheme] is not None
            and parts.username != allowed[parts.scheme]
        ):
            return None
        host, path = parts.hostname or "", parts.path
    if host != "github.com":
        return None
    names = path.strip("/").split("/")
    if len(names) != 2:
        return None
    owner, repo = names
    repo = repo.removesuffix(".git")
    if not _OWNER.match(owner) or not _REPO.match(repo) or repo in {".", ".."}:
        return None
    return f"https://github.com/{owner}/{repo}"


def project_status(
    tools: Tools,
    folder: Path,
    *,
    budget: float = GIT_BUDGET_SECONDS,
    clock: Clock = time.monotonic,
) -> dict[str, Any]:
    """The `git` object of `get_project_status`: five `git` calls at most, all together
    within `budget` seconds. What is missing when time runs out is `None`."""
    git: dict[str, Any] = {
        "is_repo": (folder / ".git").exists(),
        "branch": None,
        "detached": None,
        "dirty": None,
        "github_url": None,
        "has_remote": None,
        "ahead": None,
        "is_default_branch": None,
    }
    if not git["is_repo"]:
        return {"git": git}
    deadline = clock() + budget

    def ask(*arguments: str) -> Any:
        left = deadline - clock()
        if left <= 0:
            return None
        return tools.capture(
            ["git", "--no-optional-locks", *arguments], cwd=folder, timeout=left
        )

    head = ask("symbolic-ref", "-q", "--short", "HEAD")
    if head is not None:
        if head.returncode == 0 and head.stdout.strip():
            git["branch"], git["detached"] = head.stdout.strip(), False
        elif head.returncode == 1:  # HEAD points at a commit, not at a branch
            git["detached"] = True
    remote = ask("remote", "get-url", "origin")
    if remote is not None:
        git["has_remote"] = remote.returncode == 0
    if git["has_remote"] is False and git["detached"] is False:
        # Without a remote the usual names are all there is to go by (5.23).
        git["is_default_branch"] = git["branch"] in ("main", "master")
    if remote is not None and remote.returncode == 0:
        git["github_url"] = github_url(remote.stdout.strip())
        if git["detached"] is False:
            # What the branch of the same name on `origin` lacks. A branch that was
            # never pushed has none: then the commits that no ref of `origin` holds.
            known = f"refs/remotes/origin/{git['branch']}"
            count = ask("rev-list", "--count", f"{known}..HEAD")
            if count is not None and count.returncode != 0:
                # A main branch that is not there yet lacks everything.
                if git["branch"] in ("main", "master"):
                    count = ask("rev-list", "--count", "HEAD")
                else:
                    count = ask(
                        "rev-list", "--count", "HEAD", "--not", "--remotes=origin"
                    )
            if count is not None and count.returncode == 0:
                text_count = count.stdout.strip()
                git["ahead"] = int(text_count) if text_count.isdigit() else None
            default = ask("symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD")
            if default is not None and default.returncode in (0, 1):
                name = default.stdout.strip().removeprefix("origin/")
                # A repository that was not cloned has no origin/HEAD.
                usual = (name,) if default.returncode == 0 else ("main", "master")
                git["is_default_branch"] = git["branch"] in usual
    # A project may carry its own git settings; never let `status` start a helper.
    changes = ask("-c", "core.fsmonitor=false", "status", "--porcelain")
    if changes is not None and changes.returncode == 0:
        git["dirty"] = bool(changes.stdout.strip())
    return {"git": git}


# --- starting the programs -----------------------------------------------------------


def _launch(
    tools: Tools,
    env: Any,
    os_name: str,
    folder: Path,
    app: str,
    which: osenv.Which,
) -> str | None:
    """Start one program. None if it started, otherwise the reason it did not."""
    if not osenv.has_desktop_app(os_name, app):
        return "not_supported"
    if not env.app_available(app):
        return "not_installed"
    plan = osenv.launch_plan(os_name, app, env.resolve(app), folder, which)
    if plan is None:
        return "not_supported"
    if plan.detached:
        started = tools.start(plan.argv, cwd=folder, console=plan.console)
    else:
        started = tools.run(
            plan.argv, cwd=folder, on_line=lambda stream, line: None, timeout=30
        ).ok
    return None if started else "start_failed"


def open_apps(
    tools: Tools,
    env: Any,
    os_name: str,
    folder: Path,
    apps: list[str],
    which: osenv.Which = find_program,
) -> dict[str, Any]:
    """Start the programs for a project, like the step `open_apps` after generating,
    in the same order. `failed` names a reason: `not_supported`, `not_installed` or
    `start_failed`."""
    opened: list[str] = []
    failed: list[dict[str, str]] = []
    for app in sorted(set(apps), key=OPEN_ORDER.index):
        reason = _launch(tools, env, os_name, folder, app, which)
        if reason is None:
            opened.append(app)
        else:
            failed.append({"id": app, "reason": reason})
    return {"opened": opened, "failed": failed}


def checked_apps(value: Any, default: list[str]) -> list[str]:
    """The `apps` of `open_project`: a list of known ids, or the settings' default."""
    if value is None:
        return list(default)
    if not isinstance(value, list) or not all(
        isinstance(item, str) and item in APPS for item in value
    ):
        raise RibError(
            "invalid_request",
            text("error.invalid_request"),
            {"reason": "apps must be a list of known ids", "field": "apps"},
        )
    return list(dict.fromkeys(value))


# --- "start like this one again" -----------------------------------------------------


def _accepts(fields: dict[str, Any]) -> bool:
    """Does the draft check take this value? One value at a time, with a name that
    cannot be the reason it fails."""
    try:
        validate_draft({"project_name": "rib-restart", **fields})
    except RibError:
        return False
    return True


def _plain_option(key: str, value: Any) -> bool:
    """A template option that is carried over as it is: a yes/no switch, or a Python
    version that the draft check still accepts."""
    if key in TEMPLATE_FLAGS:
        return isinstance(value, bool)
    if key == "python_version":
        return value is None or _accepts({"template_options": {key: value}})
    return False


MAX_PYPROJECT_BYTES = 1_000_000
_REQUIREMENT_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]*")


def _package_key(requirement: str) -> str | None:
    """The normalized package name at the start of a requirement, or None."""
    match = _REQUIREMENT_NAME.match(requirement.strip())
    return re.sub(r"[-_.]+", "-", match.group()).lower() if match else None


def _is_plain(requirement: str) -> bool:
    """A name with an optional version, without a marker, a link or a path."""
    return not any(mark in requirement for mark in (";", "@", "://"))


def _declared_packages(folder: Path) -> tuple[list[str], list[str]] | None:
    """`([project].dependencies, the dev group)` of the project's `pyproject.toml`, or
    None where the file is missing, is a link, is too big, cannot be read or has no
    `[project]` table. The file is only read, never run."""
    path = folder / "pyproject.toml"
    try:
        if path.is_symlink() or not path.is_file():
            return None
        if path.stat().st_size > MAX_PYPROJECT_BYTES:
            return None
        data = tomllib.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    project = data.get("project")
    if not isinstance(project, dict):
        return None
    runtime = project.get("dependencies", [])
    groups = data.get("dependency-groups", {})
    dev = groups.get("dev", []) if isinstance(groups, dict) else []
    if not isinstance(runtime, list) or not isinstance(dev, list):
        return None
    return (
        [item for item in runtime if isinstance(item, str)],
        [item for item in dev if isinstance(item, str)],
    )


def _addon_packages(addon_ids: Any) -> set[str]:
    """The packages that the chosen add-ons bring on their own."""
    chosen = set(addon_ids) if isinstance(addon_ids, list) else set()
    found: set[str] = set()
    for addon in catalog.addons():
        if addon.get("id") in chosen:
            found.update(
                key
                for item in addon.get("auto_packages", [])
                if (key := _package_key(item))
            )
    return found


def _packages_from_pyproject(
    declared: tuple[list[str], list[str]],
    known: dict[str, str],
    from_addons: set[str],
    chosen: set[str],
    drop: Callable[[str, Any], None],
) -> tuple[list[str], list[str]]:
    """Catalog packages and extra packages as the project's own file lists them. What an
    add-on brings on its own is skipped, unless the manifest has it as a chosen package."""
    runtime, dev = declared
    by_key = {key: item for item in known if (key := _package_key(item))}
    packages: list[str] = []
    extras: list[str] = []
    seen: set[str] = set()
    own = from_addons - chosen
    for requirement in [*runtime, *dev]:
        key = _package_key(requirement)
        if key in own or not _is_plain(requirement):
            continue
        if key in by_key and by_key[key] not in packages:
            packages.append(by_key[key])
    for requirement in runtime:
        key = _package_key(requirement)
        if key is not None and _is_plain(requirement) and (key in by_key or key in own):
            continue
        if (
            key is None
            or key in seen
            or not _accepts({"extra_packages": [requirement]})
            or len(extras) >= MAX_ACTIVE_EXTRA
        ):
            drop("extra_packages", requirement)
        else:
            extras.append(requirement)
        seen.add(key or requirement)
    return packages, extras


def project_draft(
    manifest: dict[str, Any], folder: Path | None = None
) -> dict[str, Any]:
    """The equipment of a project as a draft, plus `dropped`: the values this version of
    Rib no longer has. No name, description, target, GitHub, Docker or programs. With a
    `folder`, the packages come from its `pyproject.toml` (docs/contract.md, 5.10)."""
    options = manifest["options"]
    dropped: list[dict[str, Any]] = []

    def drop(field: str, value: Any) -> None:
        dropped.append({"field": field, "value": value})

    ecosystems: list[str] = []
    for item in options.get("ecosystems", ["python"]):
        if item in ECOSYSTEMS and item not in ecosystems:
            ecosystems.append(item)
        elif item not in ECOSYSTEMS:
            drop("ecosystems", item)
    ecosystems = ecosystems or ["python"]
    has_frontend = "frontend" in ecosystems

    template: dict[str, Any] = {}
    raw = options.get("template_options", {})
    framework = raw.get("frontend_framework")
    for key, value in raw.items():
        field = f"template_options.{key}"
        if key == "frontend_framework":
            if value is None:
                template[key] = None
            elif has_frontend and value in FRONTEND_FRAMEWORKS:
                template[key] = value
            else:
                drop(field, value)
                framework = None
        elif key == "addons":
            fitting = [
                item
                for item in value
                if item in ADDONS and addon_backend(item).id in ecosystems
            ]
            template[key] = fitting
            for item in value:
                if item not in fitting:
                    drop(field, item)
        elif key == "frontend_addons":
            continue  # after the framework is known
        elif key == "desktop_identifier":
            continue  # belongs to the old project: a new one is derived from the name
        elif _plain_option(key, value):
            template[key] = value
        else:
            drop(field, value)
    effective = framework if framework in FRONTEND_FRAMEWORKS else None
    effective = effective or DEFAULT_FRONTEND_FRAMEWORK
    if "frontend_addons" in raw:
        kept = []
        for item in raw["frontend_addons"]:
            if has_frontend and effective in FRONTEND_ADDONS.get(item, ()):
                kept.append(item)
            else:
                drop("template_options.frontend_addons", item)
        template["frontend_addons"] = kept

    backend = backend_of(ecosystems)
    language = backend.id if backend is not None else None
    known = {
        item: kind
        for item, kind in catalog.catalog_kinds().items()
        if language is not None and belongs(item, language)
    }
    declared = _declared_packages(folder) if folder is not None else None
    packages: list[str] = []
    extras: list[str] = []
    if declared is not None:
        packages, extras = _packages_from_pyproject(
            declared,
            known,
            _addon_packages(template.get("addons", [])),
            {
                key
                for item in options.get("catalog_packages", [])
                if isinstance(item, str) and (key := _package_key(item))
            },
            drop,
        )
    else:
        for item in options.get("catalog_packages", []):
            if item in known:
                if item not in packages:
                    packages.append(item)
            else:
                drop("catalog_packages", item)
        for item in options.get("extra_packages", []):
            if backend is not None and _accepts(
                {"ecosystems": [backend.id], "extra_packages": [item]}
            ):
                extras.append(item)
            else:
                drop("extra_packages", item)
    frontend_chosen: list[str] = []
    for item in options.get("frontend_catalog_packages", []):
        if has_frontend and effective in FRONTEND_PACKAGES.get(item, ()):
            frontend_chosen.append(item)
        else:
            drop("frontend_catalog_packages", item)
    frontend_extras: list[str] = []
    for item in options.get("frontend_extra_packages", []):
        if has_frontend and _accepts(
            {"ecosystems": ["frontend"], "frontend_extra_packages": [item]}
        ):
            frontend_extras.append(item)
        else:
            drop("frontend_extra_packages", item)
    folders = []
    for item in options.get("folders", []):
        if _accepts({"folders": [item]}):
            folders.append(item)
        else:
            drop("folders", item)

    draft = {
        "ecosystems": ecosystems,
        "template_options": template,
        "catalog_packages": packages,
        "extra_packages": extras,
        "frontend_catalog_packages": frontend_chosen,
        "frontend_extra_packages": frontend_extras,
        "folders": folders,
    }
    try:  # the whole of it must pass the same check as any draft
        validate_draft(
            {**draft, "project_name": "rib-restart"},
            catalog_ids={*known, *frontend_chosen},
        )
    except RibError as error:
        details = {k: v for k, v in error.details.items() if k != "reason"}
        raise _not_a_project("manifest_unusable", **details) from None
    return {"draft": draft, "dropped": dropped}
