"""Build the data of the review page (`check_draft`, docs/contract.md section 5.3).

This module only reads. Everything that looks at the machine (Git identity, `gh`,
installed apps, the template revision, the file tree) comes in through the
`Environment` interface, so the logic can be tested without touching the system.
"""

from __future__ import annotations

import re
from collections.abc import Collection, Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal, Protocol

from . import catalog
from .backends import JVM, backend_of
from .draft import DEFAULT_FRONTEND_FRAMEWORK, validate_draft
from .errors import RibError
from .frontend import at_least, parse_version
from .messages import text
from .names import Names, derive_names, hub_reference
from .osenv import MACOS, WINDOWS, app_labels
from .packages import base_name
from .render import render_fingerprint
from .suggest import did_you_mean

MAX_NAME_BYTES = 255  # the longest name of one folder on the common file systems
TargetState = Literal["free", "exists", "outside_root", "blocked"]


class Environment(Protocol):
    """Everything `check_draft` needs to know about the machine and the template."""

    @property
    def project_root(self) -> Path: ...

    @property
    def default_apps(self) -> Collection[str]: ...

    @property
    def catalog(self) -> Mapping[str, str]: ...  # catalog id -> "runtime" or "dev"

    @property
    def preset_ids(self) -> Collection[str]: ...

    def template_revision(self) -> str: ...

    def preset_revision(self, preset_id: str) -> str | None: ...

    def git_identity_ok(self) -> bool: ...

    def gh_authenticated(self) -> bool: ...

    def docker_running(self) -> bool: ...

    def node_version(self) -> str | None: ...  # None: Node is not installed

    def npm_version(self) -> str | None: ...

    def cargo_version(self) -> str | None: ...  # None: Rust is not installed

    def rustc_version(self) -> str | None: ...
    def clippy_version(self) -> str | None: ...
    def rustfmt_version(self) -> str | None: ...
    def go_version(self) -> str | None: ...
    def javac_version(self) -> str | None: ...  # None: no JDK is installed

    # What the desktop part needs from the system and the machine lacks: "xcode-select"
    # (macOS), "pkg-config" or library names (Linux). [] nothing; None cannot be told
    # (Windows: Rib cannot see the C++ build tools).
    def desktop_system_missing(self) -> list[str] | None: ...

    def gh_token_scopes(self) -> set[str] | None: ...  # None: cannot be told

    def github_repo_exists(self, name: str) -> bool | None: ...  # None: cannot be told

    # registry -> user name or None; {} signed in nowhere; None cannot be told
    def docker_logins(self) -> dict[str, str | None] | None: ...

    def missing_package(self, language: str, requirements: list[str]) -> str | None: ...

    def peer_frameworks(self, requirement: str) -> tuple[str, ...]: ...

    def pinned_maven(self, requirement: str) -> str | None: ...

    def unresolvable_requirements(
        self, requirements: list[str], python_version: str
    ) -> str | None: ...  # the reason, or None if fine or could not be found out

    def app_available(self, app: str) -> bool: ...

    def resolve(self, app: str) -> str | None: ...  # terminal or editor that will open

    def preview_tree(
        self, draft: dict[str, Any], names: Names
    ) -> dict[str, Any] | None: ...


@dataclass(frozen=True)
class TargetCheck:
    state: TargetState
    path: Path
    # The folder above the target does not exist yet: generating creates it.
    creates_parent: bool = False
    # Only for "blocked": "parent_is_file" or "name_too_long".
    reason: str | None = None


def display_path(path: Path) -> str:
    """Show a path with `~` for the home folder."""
    try:
        return "~/" + path.relative_to(Path.home()).as_posix()
    except ValueError:
        return str(path)


def check_target(target_dir: str, project_root: Path) -> TargetCheck:
    """Say whether a target folder is free, taken, outside the project root or cannot be
    used (a part of the path is a file, or a name is too long). Never writes."""
    raw = Path(target_dir).expanduser()
    if any(len(part.encode("utf-8")) > MAX_NAME_BYTES for part in raw.parts):
        return TargetCheck("blocked", raw, reason="name_too_long")
    try:
        path = raw.resolve(strict=False)
        root = project_root.expanduser().resolve(strict=False)
    except OSError:
        return TargetCheck("blocked", raw, reason="name_too_long")
    if path == root or not path.is_relative_to(root):
        return TargetCheck("outside_root", path)
    if path.exists() or raw.is_symlink():
        return TargetCheck("exists", path)
    nearest = path.parent
    while not nearest.exists() and nearest != nearest.parent:
        nearest = nearest.parent
    if nearest.exists() and not nearest.is_dir():
        return TargetCheck("blocked", path, reason="parent_is_file")
    return TargetCheck("free", path, creates_parent=not path.parent.exists())


def _item(
    item_id: str,
    status: str,
    key: str,
    extra: dict[str, Any] | None = None,
    *,
    detail_params: dict[str, Any] | None = None,
    **params: Any,
) -> dict[str, Any]:
    """One entry of the review page. `key` and `params` are for the app, `label` and `detail` are English."""
    return {
        "id": item_id,
        "label": text(f"label.{item_id}"),
        "status": status,
        "key": key,
        "params": params,
        "detail": text(key, **(detail_params if detail_params is not None else params)),
        **(extra or {}),
    }


def _target_item(target: TargetCheck, continuing: bool = False) -> dict[str, Any]:
    shown = display_path(target.path)
    if target.state == "exists" and continuing:
        return _item("target", "ok", "target.continue", path=shown)
    if target.state == "outside_root":
        return _item("target", "error", "target.outside_root", path=shown)
    if target.state == "exists":
        return _item("target", "error", "target.exists", path=shown)
    if target.state == "blocked":
        return _item("target", "error", f"target.{target.reason}", path=shown)
    if target.creates_parent:
        return _item(
            "target",
            "ok",
            "target.free_new_parent",
            path=shown,
            parent=display_path(target.path.parent),
        )
    return _item("target", "ok", "target.free", path=shown)


def _template_item(draft: dict[str, Any], env: Environment) -> dict[str, Any]:
    current = env.template_revision()
    preset = draft["based_on_preset"]
    if preset is not None:
        recipe_revision = env.preset_revision(preset)
        if recipe_revision != current:
            known = recipe_revision or "unknown"
            return _item(
                "template",
                "warning",
                "template.old_recipe",
                recipe_revision=known,
                current=current,
            )
    return _item("template", "ok", "template.ok", revision=current)


def _addons_item(draft: dict[str, Any]) -> dict[str, Any]:
    """`params.addons` holds the IDs, so the app can name them in its own language;
    the English fallback `detail` is written from the English labels."""
    options = draft["template_options"]
    addons = options["addons"]
    language = next(
        (
            n
            for n in ("node", "rust", "go", "java", "kotlin")
            if n in draft["ecosystems"]
        ),
        None,
    )
    if language:
        docker = "docker_" if options["dockerfile"] else ""
        key = f"addons.list_{docker}{language}"
    elif options["dockerfile"] and "api" in addons:
        key = (
            "addons.list_docker_api_mcp"
            if "mcp_server" in addons
            else "addons.list_docker_api"
        )
    else:
        key = "addons.list"
    return _item(
        "addons",
        "ok",
        key,
        addons=list(addons),
        detail_params={"addons": ", ".join(catalog.addon_labels(addons))},
    )


def _filetree_item(
    draft: dict[str, Any], names: Names, env: Environment
) -> dict[str, Any]:
    tree = env.preview_tree(draft, names)
    if tree is None:
        return _item("filetree", "warning", "filetree.unavailable")
    files, folders = _count(tree)
    return _item(
        "filetree", "ok", "filetree.ok", {"tree": tree}, files=files, folders=folders
    )


def _count(node: dict[str, Any]) -> tuple[int, int]:
    files = folders = 0
    for child in node.get("children", []):
        if child["type"] == "dir":
            folders += 1
            sub_files, sub_folders = _count(child)
            files += sub_files
            folders += sub_folders
        else:
            files += 1
    return files, folders


def _has_packages_item(draft: dict[str, Any]) -> bool:
    """Always for Python; for the other backends when packages were chosen."""
    if "python" in draft["ecosystems"]:
        return True
    return bool(draft["catalog_packages"] or draft["extra_packages"])


def _frontend_packages_item(draft: dict[str, Any], env: Environment) -> dict[str, Any]:
    chosen = draft["frontend_catalog_packages"]
    outside = draft["frontend_extra_packages"]
    extra: dict[str, Any] = {"runtime": list(chosen), "dev": []}
    count = len(chosen) + len(outside)
    if not outside:
        return _item(
            "frontend_packages",
            "ok",
            "packages.count_one" if count == 1 else "packages.count",
            extra,
            count=count,
        )
    extra["extra"] = list(outside)
    unknown = env.missing_package("node", outside)
    if unknown:
        name = base_name("node", unknown)
        close = did_you_mean(name, language="node")
        extra["did_you_mean"] = close
        extra["unknown_package"] = name
        return _item(
            "frontend_packages",
            "error",
            "packages.unresolvable_suggest" if close else "packages.unresolvable",
            extra,
            reason=f"{unknown} was not found in the package registry",
            suggestions=", ".join(close),
            count=count,
        )
    framework = (
        draft["template_options"].get("frontend_framework")
        or DEFAULT_FRONTEND_FRAMEWORK
    )
    other = []
    for requirement in outside:
        needs = env.peer_frameworks(requirement)
        if needs and framework not in needs:
            names = "/".join(name.capitalize() for name in needs)
            other.append(f"{base_name('node', requirement)} ({names})")
    if other:
        return _item(
            "frontend_packages",
            "warning",
            "packages.wrong_framework",
            extra,
            packages=", ".join(other),
            framework=framework.capitalize(),
        )
    return _item(
        "frontend_packages",
        "warning",
        "packages.count_one_extra" if count == 1 else "packages.count_extra",
        extra,
        count=count,
        outside=len(outside),
    )


def _packages_item(draft: dict[str, Any], env: Environment) -> dict[str, Any]:
    chosen = draft["catalog_packages"]
    backend = backend_of(draft["ecosystems"])
    language = backend.id if backend is not None else "python"
    runtime = [name for name in chosen if env.catalog.get(name) == "runtime"]
    dev = [name for name in chosen if env.catalog.get(name) == "dev"]
    extra = {
        "runtime": runtime,
        "dev": dev,
        "inactive_suggestions": list(draft["suggested_extra_packages"]),
    }
    outside = draft["extra_packages"]
    count = len(chosen) + len(outside)
    if outside and language != "python":
        unknown = env.missing_package(language, outside)
        if unknown:
            name = base_name(language, unknown)
            close = did_you_mean(name, language=language)
            extra["extra"] = list(outside)
            extra["did_you_mean"] = close
            extra["unknown_package"] = name
            return _item(
                "packages",
                "error",
                "packages.unresolvable_suggest" if close else "packages.unresolvable",
                extra,
                reason=f"{unknown} was not found in the package registry",
                suggestions=", ".join(close),
                count=count,
            )
    if outside:
        extra["extra"] = list(outside)
        reason = None
        if language == "python":
            reason = env.unresolvable_requirements(
                [*runtime, *outside],
                draft["template_options"].get("python_version")
                or catalog.DEFAULT_PYTHON,
            )
        if reason:
            unknown = re.match(r"(\S+) was not found in the package registry", reason)
            close = did_you_mean(unknown.group(1)) if unknown else []
            extra["did_you_mean"] = close
            extra["unknown_package"] = unknown.group(1) if unknown else None
            return _item(
                "packages",
                "error",
                "packages.unresolvable_suggest" if close else "packages.unresolvable",
                extra,
                reason=reason,
                suggestions=", ".join(close),
                count=count,
            )
        return _item(
            "packages",
            "warning",
            "packages.count_one_extra" if count == 1 else "packages.count_extra",
            extra,
            count=count,
            outside=len(outside),
        )
    return _item(
        "packages",
        "ok",
        "packages.count_one" if count == 1 else "packages.count",
        extra,
        count=count,
    )


def _folders_item(draft: dict[str, Any]) -> dict[str, Any]:
    folders = list(draft["folders"])
    if not folders:
        return _item("folders", "ok", "folders.none", {"folders": folders})
    return _item(
        "folders",
        "ok",
        "folders.list",
        {"folders": folders},
        folders=", ".join(folders),
    )


def _frontend_addons_item(draft: dict[str, Any]) -> dict[str, Any]:
    """Like `_addons_item`: `params.addons` holds the IDs for the app."""
    addons = draft["template_options"]["frontend_addons"]
    return _item(
        "frontend_addons",
        "ok",
        "frontend_addons.list",
        addons=list(addons),
        detail_params={"addons": ", ".join(catalog.addon_labels(addons))},
    )


def _node_command(env: Environment, *, upgrade: bool = False) -> dict[str, Any] | None:
    """What the app offers to copy when Node is missing or too old. Rib never runs it.
    Only where one command works without further choices (Homebrew, winget)."""
    os_name = getattr(env, "os_name", None)
    has = getattr(env, "has_package_manager", lambda name: True)
    if os_name == MACOS and has("brew"):
        command = "brew upgrade node" if upgrade else "brew install node"
    elif os_name == WINDOWS and has("winget"):
        command = (
            "winget upgrade OpenJS.NodeJS.LTS"
            if upgrade
            else "winget install OpenJS.NodeJS.LTS"
        )
    else:
        return None
    return {"install_command": command}


def _frontend_item(draft: dict[str, Any], env: Environment) -> dict[str, Any]:
    """Node and npm for the frontend part. An unreadable version never blocks."""
    options = draft["template_options"]
    required = catalog.node_min(
        options["frontend_framework"], options["frontend_addons"]
    )
    node = env.node_version()
    if node is None:
        return _item(
            "frontend",
            "error",
            "frontend.node_missing",
            _node_command(env),
            required=required,
        )
    if at_least(node, required) is False:
        return _item(
            "frontend",
            "error",
            "frontend.node_too_old",
            _node_command(env, upgrade=True),
            found=node.lstrip("v"),
            required=required,
        )
    npm = env.npm_version()
    if npm is None:
        return _item("frontend", "error", "frontend.npm_missing", _node_command(env))
    return _item(
        "frontend", "ok", "frontend.ok", node=node.lstrip("v"), npm=npm.lstrip("v")
    )


def _backend_item(
    language: str, env: Environment, sqlite: bool = False
) -> dict[str, Any]:
    """The tools of a Node or Rust backend. An unreadable version never blocks."""
    if language == "rust":
        return _rust_backend_item(env, sqlite)
    if language == "go":
        return _go_backend_item(env)
    if language in JVM:
        return _java_backend_item(env)
    required = catalog.backend_node_min(language)
    node = env.node_version()
    if node is None:
        return _item(
            "backend",
            "error",
            "backend.node_missing",
            _node_command(env),
            required=required,
        )
    if at_least(node, required) is False:
        return _item(
            "backend",
            "error",
            "backend.node_too_old",
            _node_command(env, upgrade=True),
            found=node.lstrip("v"),
            required=required,
        )
    npm = env.npm_version()
    if npm is None:
        return _item("backend", "error", "backend.npm_missing", _node_command(env))
    return _item(
        "backend", "ok", "backend.ok", node=node.lstrip("v"), npm=npm.lstrip("v")
    )


def _go_backend_item(env: Environment) -> dict[str, Any]:
    required = catalog.backend_go_min()
    found = env.go_version()
    if found is None:
        return _item(
            "backend",
            "error",
            "backend.go_missing",
            _go_command(env),
            required=required,
        )
    if at_least(found, required) is False:
        return _item(
            "backend",
            "error",
            "backend.go_too_old",
            _go_command(env, upgrade=True),
            found=_version_number(found),
            required=required,
        )
    return _item("backend", "ok", "backend.go_ok", go=_version_number(found))


def _go_command(env: Environment, *, upgrade: bool = False) -> dict[str, Any] | None:
    os_name = getattr(env, "os_name", None)
    has = getattr(env, "has_package_manager", lambda name: True)
    if os_name == MACOS and has("brew"):
        command = "brew upgrade go" if upgrade else "brew install go"
    elif os_name == WINDOWS and has("winget"):
        command = "winget upgrade GoLang.Go" if upgrade else "winget install GoLang.Go"
    else:
        return None
    return {"install_command": command}


def _java_backend_item(env: Environment) -> dict[str, Any]:
    """A JDK is all it takes: Gradle comes with the project (`gradlew`)."""
    required = catalog.backend_java_min()
    found = env.javac_version()
    if found is None:
        return _item(
            "backend",
            "error",
            "backend.java_missing",
            _java_command(env),
            required=required,
        )
    major = _jdk_major(found)
    if major is not None and major < int(required):
        return _item(
            "backend",
            "error",
            "backend.java_too_old",
            _java_command(env),
            found=_jdk_version(found),
            required=required,
        )
    return _item("backend", "ok", "backend.java_ok", java=_jdk_version(found))


def _jdk_version(output: str) -> str:
    """`javac 25` or `javac 21.0.4` without the program name. A first release has
    no dots, so the usual version parsing does not fit."""
    match = re.search(r"\d+(?:\.\d+)*", output)
    return match.group(0) if match else output.strip()


def _jdk_major(output: str) -> int | None:
    match = re.search(r"\d+", output)
    return int(match.group(0)) if match else None


def _java_command(env: Environment) -> dict[str, Any] | None:
    """The same command installs a missing and an outdated JDK: the release is part
    of the package name."""
    os_name = getattr(env, "os_name", None)
    has = getattr(env, "has_package_manager", lambda name: True)
    release = catalog.backend_java_min()
    if os_name == MACOS and has("brew"):
        command = f"brew install --cask temurin@{release}"
    elif os_name == WINDOWS and has("winget"):
        command = f"winget install EclipseAdoptium.Temurin.{release}.JDK"
    else:
        return None
    return {"install_command": command}


def _rust_backend_item(env: Environment, sqlite: bool = False) -> dict[str, Any]:
    required = catalog.sqlite_rust_min() if sqlite else catalog.backend_rust_min()
    cargo, rustc = env.cargo_version(), env.rustc_version()
    if cargo is None or rustc is None:
        return _item("backend", "error", "backend.rust_missing", required=required)
    if at_least(rustc, required) is False:
        return _item(
            "backend",
            "error",
            "backend.rust_too_old",
            found=_version_number(rustc),
            required=required,
        )
    if env.clippy_version() is None or env.rustfmt_version() is None:
        return _item("backend", "error", "backend.rust_components_missing")
    return _item("backend", "ok", "backend.rust_ok", rust=_version_number(rustc))


def _desktop_item(env: Environment) -> dict[str, Any]:
    """Rust and the system tools for the desktop part. An unreadable version never
    blocks; what is missing is named so that the page can say what to install."""
    required = catalog.rust_min()
    cargo, rustc = env.cargo_version(), env.rustc_version()
    if cargo is None or rustc is None:
        return _item("desktop", "error", "desktop.rust_missing", required=required)
    if at_least(rustc, required) is False:
        return _item(
            "desktop",
            "error",
            "desktop.rust_too_old",
            found=_version_number(rustc),
            required=required,
        )
    missing = env.desktop_system_missing()
    if missing is None:
        return _item("desktop", "warning", "desktop.system_unchecked")
    if "xcode-select" in missing:
        return _item("desktop", "error", "desktop.xcode_missing")
    if missing:
        return _item(
            "desktop", "error", "desktop.system_missing", missing=", ".join(missing)
        )
    return _item("desktop", "ok", "desktop.ok", rust=_version_number(rustc))


def _version_number(output: str) -> str:
    """`rustc 1.90.0 (abc 2025-09-14)` becomes `1.90.0`."""
    parsed = parse_version(output)
    return ".".join(str(part) for part in parsed) if parsed else output.strip()


def _git_item(env: Environment) -> dict[str, Any]:
    if env.git_identity_ok():
        return _item("git", "ok", "git.ok")
    return _item("git", "error", "git.identity_missing")


def _github_item(
    draft: dict[str, Any], env: Environment, license_missing: bool
) -> dict[str, Any]:
    github = draft["github"]
    if not github["create"]:
        return _item("github", "ok", "github.local_only")
    if license_missing:
        return _item("github", "error", "github.license_required")
    if not env.gh_authenticated():
        return _item("github", "error", "github.not_authenticated")
    if env.github_repo_exists(github["repo_name"]):
        return _item("github", "error", "github.repo_exists", repo=github["repo_name"])
    public = github["visibility"] == "public"
    key = f"github.{'public' if public else 'private'}_{'push' if github['push'] else 'nopush'}"
    return _item("github", "ok", key, {"highlight": public}, repo=github["repo_name"])


_DOCKER_TARGET_KEYS = {
    ("ghcr",): "docker_image.ghcr",
    ("dockerhub",): "docker_image.dockerhub",
    ("ghcr", "dockerhub"): "docker_image.both",
}


def _login_problem(
    draft: dict[str, Any], env: Environment
) -> tuple[str, dict[str, Any]] | None:
    """A sign-in that looks missing or wrong. Only a warning: Docker's sign-in can be kept
    in places Rib cannot read, so Rib says what it sees and never blocks on it."""
    if not draft["docker_push"]:
        return None
    logins = env.docker_logins()
    if logins is None:
        return None
    if "dockerhub" in draft["docker_push"]:
        if "hub" not in logins:
            return "docker_image.hub_not_signed_in", {}
        known = logins["hub"]
        typed = draft["docker_hub_user"]
        if known and typed and known.lower() != typed.lower():
            return "docker_image.hub_user_mismatch", {
                "signed_in_as": known,
                "typed": typed,
            }
    if "ghcr" in draft["docker_push"] and "ghcr.io" not in logins:
        return "docker_image.ghcr_not_signed_in", {}
    return None


def _docker_item(
    draft: dict[str, Any], names: Names, env: Environment
) -> dict[str, Any]:
    if not env.docker_running():
        return _item("docker_image", "error", "docker_image.not_running")
    key = _DOCKER_TARGET_KEYS.get(tuple(draft["docker_push"]), "docker_image.local")
    if "ghcr" in draft["docker_push"]:
        scopes = env.gh_token_scopes()
        if scopes is not None and "write:packages" not in scopes:
            return _item("docker_image", "error", "docker_image.ghcr_scope_missing")
    problem = _login_problem(draft, env)
    if problem is not None:
        return _item("docker_image", "warning", problem[0], **problem[1])
    if "dockerhub" in draft["docker_push"]:
        # Show the full name, so a wrong Docker Hub account name is seen before the push.
        hub_image = hub_reference(draft["docker_hub_user"], names.slug)
        # A new Docker Hub repository may be public, and the image holds the project files.
        return _item("docker_image", "warning", key, hub_image=hub_image)
    return _item("docker_image", "ok", key)


def _apps_item(draft: dict[str, Any], env: Environment) -> dict[str, Any]:
    wanted = (
        draft["apps_to_open"]
        if draft["apps_to_open"] is not None
        else list(env.default_apps)
    )
    labels = app_labels(
        getattr(env, "os_name", MACOS), env.resolve("warp"), env.resolve("editor")
    )
    missing = [app for app in wanted if not env.app_available(app)]
    if missing:
        return _item(
            "apps",
            "warning",
            "apps.missing",
            apps=", ".join(labels[app] for app in missing),
        )
    if not wanted:
        return _item("apps", "ok", "apps.none")
    return _item("apps", "ok", "apps.ok", apps=", ".join(labels[app] for app in wanted))


def _allow_missing_license(raw: Any) -> tuple[Any, bool]:
    """A public repository without a license is a red item on the review page, not a crash.

    The app lets people switch to "public" before they pick a license. For validation we
    fill in a placeholder and remember to show the problem.
    """
    github = raw.get("github") if isinstance(raw, dict) else None
    if (
        isinstance(github, dict)
        and github.get("create") is True
        and github.get("visibility") == "public"
        and github.get("license") is None
    ):
        return {**raw, "github": {**github, "license": "none"}}, True
    return raw, False


def check_draft(
    raw_draft: Any,
    target_dir: str,
    env: Environment,
    continue_from: Mapping[str, str] | None = None,
) -> dict[str, Any]:
    """Return the review page data. Raises `RibError` if the draft itself is invalid.

    `continue_from` (`target_dir` and `fingerprint` of a failed run whose project folder
    exists) lets the same folder be used again, as long as nothing that decides which
    files exist was changed."""
    checked, license_missing = _allow_missing_license(raw_draft)
    draft = validate_draft(
        checked, catalog_ids=set(env.catalog), preset_ids=set(env.preset_ids)
    )
    names = derive_names(draft["project_name"])
    target = check_target(target_dir, env.project_root)
    continuing = (
        continue_from is not None
        and target.state == "exists"
        and target.path
        == check_target(continue_from["target_dir"], env.project_root).path
        and continue_from["fingerprint"] == render_fingerprint(draft)
    )

    items = [
        _target_item(target, continuing),
        _template_item(draft, env),
        *([_addons_item(draft)] if draft["template_options"]["addons"] else []),
        _filetree_item(draft, names, env),
        *([_packages_item(draft, env)] if _has_packages_item(draft) else []),
        *(
            [_frontend_packages_item(draft, env)]
            if draft["frontend_catalog_packages"] or draft["frontend_extra_packages"]
            else []
        ),
        *(
            _backend_item(language, env, bool(draft["template_options"].get("sqlite")))
            for language in ("node", "rust", "go", *JVM)
            if language in draft["ecosystems"]
        ),
        *([_frontend_item(draft, env)] if "frontend" in draft["ecosystems"] else []),
        *(
            [_frontend_addons_item(draft)]
            if draft["template_options"]["frontend_addons"]
            else []
        ),
        *([_desktop_item(env)] if "desktop" in draft["ecosystems"] else []),
        _folders_item(draft),
        _git_item(env),
        _github_item(draft, env, license_missing),
    ]
    if draft["docker_build"] or draft["docker_push"]:
        items.append(_docker_item(draft, names, env))
    items.append(_apps_item(draft, env))

    blocking = next((item for item in items if item["status"] == "error"), None)
    return {
        "can_generate": blocking is None,
        "blocking_message": blocking["detail"] if blocking else None,
        "blocking_item": blocking["id"] if blocking else None,
        "items": items,
    }


__all__ = [
    "Environment",
    "RibError",
    "TargetCheck",
    "check_draft",
    "check_target",
    "display_path",
]
