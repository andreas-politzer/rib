"""The real `Environment`: looks at this Mac, read-only.

It starts only a few fixed programs (`git config`, `gh auth status`), always as a list of
arguments without a shell, with a time limit, and never keeps or returns what they print.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from collections.abc import Callable, Collection, Mapping
from pathlib import Path
from typing import Any
from urllib.parse import quote

from . import maven, osenv
from .backends import JVM
from .errors import RibError
from .names import Names
from .render import DEFAULT_TEMPLATE_DIR, frontend_templates_root, preview_tree
from .tools import program, search_path_extras
from .tools import which as find_program

DOCKER_BUNDLE = "Docker.app"
COMMAND_TIMEOUT_SECONDS = 10
# Answers about GitHub and Docker sign-ins are kept this long, so the review page does not
# wait for the network on every click, and a fixed sign-in still shows up quickly.
CACHE_SECONDS = 10.0
_HUB_HOSTS = ("index.docker.io", "docker.io", "registry-1.docker.io")
_SAFE_HELPER = re.compile(r"[A-Za-z0-9._-]+")
_SCOPES_HEADER = re.compile(
    r"^x-oauth-scopes:[ \t]*(.*)$", re.IGNORECASE | re.MULTILINE
)
RESOLVE_TIMEOUT_SECONDS = 30
# The only answers of `uv` that mean "this cannot be installed". Anything else (no
# network, a package that needs building, ...) is not reported: the real run shows it.
_UNSATISFIABLE = (
    re.compile(r"(\S+ was not found in the package registry)"),
    re.compile(r"(only [^\s,]+ is available and you require [^\s,]+)"),
    re.compile(r"(there is no version of [^\s,]+ and you require [^\s,]+)"),
)
EXTRA_PATH = ("/opt/homebrew/bin", "/usr/local/bin")
# The libraries of the desktop part on Linux, as `pkg-config` names them (the list of
# https://v2.tauri.app/start/prerequisites/ for Debian and Ubuntu).
LINUX_DESKTOP_MODULES = (
    "webkit2gtk-4.1",
    "gtk+-3.0",
    "librsvg-2.0",
    "openssl",
    "ayatana-appindicator3-0.1",
)

Runner = Callable[..., "subprocess.CompletedProcess[str]"]


def parse_gh_user(output: str) -> tuple[set[str] | None, str | None]:
    """Read `gh api -i user`: the scopes of the token and the account name.
    The scopes are None if GitHub does not send them (fine-grained tokens)."""
    head, _, body = output.replace("\r\n", "\n").partition("\n\n")
    match = _SCOPES_HEADER.search(head)
    scopes = (
        {part.strip() for part in match.group(1).split(",") if part.strip()}
        if match
        else None
    )
    try:
        login = json.loads(body).get("login")
    except (ValueError, AttributeError):
        login = None
    return scopes, login if isinstance(login, str) and login else None


def registry_name(server: str) -> str:
    """`https://index.docker.io/v1/` becomes "hub", `ghcr.io` stays `ghcr.io`."""
    host = server.strip().lower()
    host = host.removeprefix("https://").removeprefix("http://").split("/")[0]
    return "hub" if host in _HUB_HOSTS else host


def _holds_credential(entry: object) -> bool:
    """True if an `auths` entry carries a credential itself (the value is not looked at)."""
    if not isinstance(entry, Mapping):
        return False
    return any(
        isinstance(entry.get(key), str) and bool(entry.get(key))
        for key in ("auth", "identitytoken")
    )


def registry_logins(
    config: Mapping[str, Any],
    helper_list: Callable[[str], dict[str, str] | None],
) -> dict[str, str | None] | None:
    """Which registries Docker is signed in to, from `~/.docker/config.json`.

    Only server names and, if a credential helper lists them, user names are read, never a
    password or token. The result maps a registry to the user name (or None if it is not
    known). `{}` means signed in nowhere, None means it cannot be told.
    """
    found: dict[str, str | None] = {}
    auths = config.get("auths")
    if isinstance(auths, dict):
        for server, entry in auths.items():
            # An empty entry is only a marker ("the credentials are in the store"), and
            # Docker Desktop leaves one behind after a sign-out. Only a stored credential
            # counts here; whether one exists is checked, never read.
            if _holds_credential(entry):
                found.setdefault(registry_name(str(server)), None)
    helpers: set[str] = set()
    store = config.get("credsStore")
    if isinstance(store, str) and store:
        helpers.add(store)
    per_registry = config.get("credHelpers")
    if isinstance(per_registry, dict):
        helpers.update(v for v in per_registry.values() if isinstance(v, str) and v)
    for helper in sorted(helpers):
        listed = helper_list(helper)
        if listed is None:
            return None
        for server, user in listed.items():
            found[registry_name(server)] = user or None
    return found


def template_revision(template_dir: Path) -> str:
    """Short hash of the template's files, or "none" if there are none.

    It depends only on names and contents, so it is the same in a clone, in an
    installed package and in a bundled app (no Git needed).
    """
    if not template_dir.is_dir():
        return "none"
    digest = hashlib.sha256()
    files = 0
    # The frontend template is part of the same revision. A folder that is missing
    # adds nothing, so a template without it keeps its old revision.
    backends = template_dir.with_name(f"{template_dir.name}_backend")
    for base in (template_dir, frontend_templates_root(template_dir), backends):
        for path in sorted(p for p in base.rglob("*") if p.is_file()):
            files += 1
            digest.update(path.relative_to(base).as_posix().encode())
            digest.update(b"\0")
            digest.update(path.read_bytes())
            digest.update(b"\0")
    return digest.hexdigest()[:7] if files else "none"


def _lookup(language: str, requirement: str) -> tuple[list[str], tuple[str, ...]]:
    """The command that asks for a package, and what its output says when there is none."""
    if language == "node":
        return ["npm", "view", requirement, "name"], ("e404", "404 not found")
    if language == "rust":
        return ["cargo", "info", requirement], ("could not find",)
    query = requirement if "@" in requirement else f"{requirement}@latest"
    return ["go", "list", "-m", query], (
        "404 not found",
        "410 gone",
        "repository not found",
        "unrecognized import path",
        "unknown revision",
    )


class SystemEnvironment:
    """Answers the questions of `check_draft` from the real machine."""

    def __init__(
        self,
        project_root: Path,
        catalog: Mapping[str, str],
        preset_ids: Collection[str] = (),
        default_apps: Collection[str] = ("warp", "editor", "finder"),
        editor: str = "auto",
        terminal: str = "auto",
        template_revision: str = "none",
        preset_revisions: Mapping[str, str] | None = None,
        run: Runner = subprocess.run,
        application_dirs: Collection[Path] | None = None,
        template_dir: Path = DEFAULT_TEMPLATE_DIR,
        os_name: str | None = None,
        which: osenv.Which = find_program,
    ) -> None:
        self.os_name = os_name or osenv.detect()
        self._which = which
        self.project_root = project_root
        self.catalog = catalog
        self.preset_ids = preset_ids
        self.default_apps = default_apps
        self._editor = editor
        self._terminal = terminal
        self._template_revision = template_revision
        self._preset_revisions = dict(preset_revisions or {})
        self._run = run
        self._cache: dict[str, tuple[float, Any]] = {}
        self._template_dir = template_dir
        self._application_dirs = (
            tuple(application_dirs)
            if application_dirs is not None
            else (Path("/Applications"), Path.home() / "Applications")
        )

    def template_revision(self) -> str:
        return self._template_revision

    def preset_revision(self, preset_id: str) -> str | None:
        return self._preset_revisions.get(preset_id)

    def git_identity_ok(self) -> bool:
        return all(self._git_config_value(key) for key in ("user.name", "user.email"))

    def gh_authenticated(self) -> bool:
        result = self._command(["gh", "auth", "status"])
        return result is not None and result.returncode == 0

    def _cached(self, key: str, fetch: Callable[[], Any]) -> Any:
        now = time.monotonic()
        hit = self._cache.get(key)
        if hit is not None and now - hit[0] < CACHE_SECONDS:
            return hit[1]
        value = fetch()
        self._cache[key] = (now, value)
        return value

    def _gh_user(self) -> tuple[set[str] | None, str | None]:
        def fetch() -> tuple[set[str] | None, str | None]:
            result = self._command(["gh", "api", "-i", "user"])
            if result is None or result.returncode != 0:
                return None, None
            return parse_gh_user(result.stdout)

        return self._cached("gh_user", fetch)

    def gh_token_scopes(self) -> set[str] | None:
        """What the GitHub sign-in may do, or None if that cannot be told."""
        return self._gh_user()[0]

    def github_repo_exists(self, name: str) -> bool | None:
        """Is there already a repository with this name in the signed-in account?
        None if that cannot be told (no network, no answer)."""
        login = self._gh_user()[1]
        if not login:
            return None

        def fetch() -> bool | None:
            path = f"repos/{quote(login, safe='')}/{quote(name, safe='')}"
            result = self._command(["gh", "api", path, "--silent"])
            if result is None:
                return None
            if result.returncode == 0:
                return True
            return False if "HTTP 404" in (result.stderr or "") else None

        return self._cached(f"repo:{name}", fetch)

    def docker_logins(self) -> dict[str, str | None] | None:
        def fetch() -> dict[str, str | None] | None:
            base = os.environ.get("DOCKER_CONFIG")
            path = (Path(base) if base else Path.home() / ".docker") / "config.json"
            if not path.exists():
                return {}
            try:
                config = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                return None
            if not isinstance(config, dict):
                return None
            return registry_logins(config, self._helper_list)

        return self._cached("docker_logins", fetch)

    def _helper_list(self, helper: str) -> dict[str, str] | None:
        """`docker-credential-<helper> list` names servers and users, never secrets."""
        if not _SAFE_HELPER.fullmatch(helper):
            return None
        result = self._command([f"docker-credential-{helper}", "list"])
        if result is None or result.returncode != 0:
            return None
        try:
            data = json.loads(result.stdout)
        except ValueError:
            return None
        if not isinstance(data, dict):
            return None
        return {str(server): str(user) for server, user in data.items()}

    def node_version(self) -> str | None:
        """The installed Node (for example `v22.12.0`), or None if there is none."""
        return self._tool_version(["node", "--version"])

    def npm_version(self) -> str | None:
        return self._tool_version(["npm", "--version"])

    def cargo_version(self) -> str | None:
        return self._tool_version(["cargo", "--version"])

    def rustc_version(self) -> str | None:
        return self._tool_version(["rustc", "--version"])

    def clippy_version(self) -> str | None:
        return self._tool_version(["cargo", "clippy", "--version"])

    def rustfmt_version(self) -> str | None:
        return self._tool_version(["cargo", "fmt", "--version"])

    def go_version(self) -> str | None:
        return self._tool_version(["go", "version"])

    def javac_version(self) -> str | None:
        return self._tool_version(["javac", "-version"])

    def desktop_system_missing(self) -> list[str] | None:
        """What the desktop part needs and this machine lacks (see `check.Environment`).
        The libraries are asked from `pkg-config`; nothing is installed or changed."""
        return self._cached("desktop_system", self._desktop_system_missing)

    def _desktop_system_missing(self) -> list[str] | None:
        if sys.platform == "darwin":
            result = self._command(["xcode-select", "-p"])
            if result is None:
                return None
            return [] if result.returncode == 0 else ["xcode-select"]
        if sys.platform.startswith("linux"):
            probe = self._command(["pkg-config", "--version"])
            if probe is None or probe.returncode != 0:
                return ["pkg-config"]
            missing = []
            for module in LINUX_DESKTOP_MODULES:
                found = self._command(["pkg-config", "--exists", module])
                if found is None or found.returncode != 0:
                    missing.append(module)
            return missing
        return None

    def _tool_version(self, argv: list[str]) -> str | None:
        def fetch() -> str | None:
            result = self._command([program(argv[0]), *argv[1:]])
            if result is None or result.returncode != 0:
                return None
            return result.stdout.strip() or None

        return self._cached(" ".join(argv), fetch)

    def docker_running(self) -> bool:
        # `docker info` needs the daemon, so it also fails when Docker is installed
        # but not started. The check only runs when the draft asks for an image push.
        result = self._command(["docker", "info", "--format", "{{.ServerVersion}}"])
        return result is not None and result.returncode == 0

    def peer_frameworks(self, requirement: str) -> tuple[str, ...]:
        """The frontend frameworks an npm package says it builds on (its peer
        dependencies). Empty when it names none or nothing could be found out."""
        npm = self._which("npm")
        if npm is None:
            return ()
        env = dict(os.environ)
        env["PATH"] = os.pathsep.join([*search_path_extras(), env.get("PATH", "")])
        try:
            with tempfile.TemporaryDirectory(prefix="rib-check-") as cwd:
                done = self._run(
                    [npm, "view", requirement, "peerDependencies", "--json"],
                    capture_output=True,
                    text=True,
                    timeout=RESOLVE_TIMEOUT_SECONDS,
                    check=False,
                    shell=False,
                    env=env,
                    cwd=cwd,
                )
            if done.returncode != 0:
                return ()
            found = json.loads(done.stdout or "{}")
        except (OSError, subprocess.SubprocessError, ValueError):
            return ()
        # A version range can match several releases: npm lists them, newest last.
        if isinstance(found, list):
            found = found[-1] if found else {}
        if not isinstance(found, dict):
            return ()
        return tuple(name for name in ("react", "vue", "svelte") if name in found)

    def missing_package(self, language: str, requirements: list[str]) -> str | None:
        """The first of the extra packages of a Node, Rust or Go project that its
        registry does not know, asked with the language's own program (so the person's
        registry settings apply). No program, no network or an unclear answer is None,
        so this never blocks on a guess."""
        if language in JVM:
            return next((r for r in requirements if maven.missing(r)), None)
        env = dict(os.environ)
        env["PATH"] = os.pathsep.join([*search_path_extras(), env.get("PATH", "")])
        for requirement in requirements:
            argv, missing_signs = _lookup(language, requirement)
            found = self._which(argv[0])
            if found is None:
                return None
            try:
                with tempfile.TemporaryDirectory(prefix="rib-check-") as cwd:
                    done = self._run(
                        [found, *argv[1:]],
                        capture_output=True,
                        text=True,
                        timeout=RESOLVE_TIMEOUT_SECONDS,
                        check=False,
                        shell=False,
                        env=env,
                        cwd=cwd,
                    )
            except (OSError, subprocess.SubprocessError):
                return None
            if done.returncode == 0:
                # npm answers a version that does not exist with nothing at all.
                if language == "node" and not done.stdout.strip():
                    return requirement
                continue
            output = f"{done.stdout}\n{done.stderr}".lower()
            if "dial tcp" in output:
                return None
            if any(sign in output for sign in missing_signs):
                return requirement
        return None

    def pinned_maven(self, requirement: str) -> str | None:
        """`group:artifact:version`, with the newest release if none was given."""
        return maven.pinned(requirement)

    def unresolvable_requirements(
        self, requirements: list[str], python_version: str
    ) -> str | None:
        """Let `uv` work out the packages without installing or building anything.
        Returns what `uv` gives as the reason if one of them cannot be had (a wrong name
        or version), otherwise None. No network or an unclear answer is also None, so
        this never blocks on a guess."""
        env = dict(os.environ)
        env["PATH"] = os.pathsep.join([*search_path_extras(), env.get("PATH", "")])
        argv = [
            "uv",
            "pip",
            "compile",
            "--quiet",
            "--no-header",
            "--no-build",
            "--python-version",
            python_version,
            "-",
        ]
        try:
            with tempfile.TemporaryDirectory(prefix="rib-check-") as cwd:
                done = self._run(
                    argv,
                    input="\n".join(requirements),
                    capture_output=True,
                    text=True,
                    timeout=RESOLVE_TIMEOUT_SECONDS,
                    check=False,
                    shell=False,
                    env=env,
                    cwd=cwd,
                )
        except (OSError, subprocess.SubprocessError):
            return None
        if done.returncode == 0:
            return None
        for pattern in _UNSATISFIABLE:
            found = pattern.search(done.stderr or "")
            if found:
                return found.group(1)
        return None

    def resolve(self, app: str) -> str | None:
        """The terminal (`warp`) or editor that will open: the chosen one if it is
        installed, with `auto` the first installed one. None for the other apps."""
        choice = {"warp": self._terminal, "editor": self._editor}.get(app)
        if choice is None:
            return None
        return osenv.resolve(self.os_name, app, choice, self._installed)

    def has_package_manager(self, name: str) -> bool:
        """Is `brew` or `winget` on this machine? Used to decide which install command to offer."""
        return self._which(name) is not None

    def app_available(self, app: str) -> bool:
        if app in ("warp", "editor"):
            return self.resolve(app) is not None
        if app == "finder":
            if self.os_name == osenv.LINUX:
                return self._which("xdg-open") is not None
            if self.os_name == osenv.WINDOWS:
                return self._which("explorer") is not None
            return True
        if app == "docker":
            return self.os_name == osenv.MACOS and self._bundle_exists(DOCKER_BUNDLE)
        return False

    def _installed(self, program_id: str) -> bool:
        if self.os_name == osenv.MACOS:
            if program_id == "apple-terminal":
                return True  # part of macOS
            _, bundle = {**osenv.MACOS_TERMINALS, **osenv.MACOS_EDITORS}[program_id]
            return self._bundle_exists(bundle)
        if self.os_name == osenv.WINDOWS:
            return self._which(osenv.windows_command(program_id)) is not None
        return self._which(program_id) is not None

    def _bundle_exists(self, bundle: str) -> bool:
        return any((folder / bundle).exists() for folder in self._application_dirs)

    def preview_tree(
        self, draft: dict[str, Any], names: Names
    ) -> dict[str, Any] | None:
        try:
            return preview_tree(self._template_dir, draft, names)
        except (RibError, KeyError, TypeError, ValueError):
            # The preview is optional: `check_draft` shows a warning instead.
            return None

    def _git_config_value(self, key: str) -> bool:
        result = self._command(["git", "config", "--get", key])
        return (
            result is not None
            and result.returncode == 0
            and bool(result.stdout.strip())
        )

    def _command(self, argv: list[str]) -> subprocess.CompletedProcess[str] | None:
        env = dict(os.environ)
        env["PATH"] = os.pathsep.join([*search_path_extras(), env.get("PATH", "")])
        env["GIT_TERMINAL_PROMPT"] = "0"
        try:
            return self._run(
                argv,
                capture_output=True,
                text=True,
                timeout=COMMAND_TIMEOUT_SECONDS,
                check=False,
                shell=False,
                env=env,
            )
        except (OSError, subprocess.SubprocessError):
            return None
