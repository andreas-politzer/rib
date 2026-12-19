"""The real `Environment`: looks at this Mac, read-only.

It starts only a few fixed programs (`git config`, `gh auth status`), always as a list of
arguments without a shell, with a time limit, and never keeps or returns what they print.
"""

from __future__ import annotations

import hashlib
import os
import re
import subprocess
import tempfile
from collections.abc import Callable, Collection, Mapping
from pathlib import Path
from typing import Any

from . import osenv
from .errors import RibError
from .names import Names
from .render import DEFAULT_TEMPLATE_DIR, preview_tree
from .tools import search_path_extras
from .tools import which as find_program

DOCKER_BUNDLE = "Docker.app"
COMMAND_TIMEOUT_SECONDS = 10
RESOLVE_TIMEOUT_SECONDS = 30
# The only answers of `uv` that mean "this cannot be installed". Anything else (no
# network, a package that needs building, ...) is not reported: the real run shows it.
_UNSATISFIABLE = (
    re.compile(r"(\S+ was not found in the package registry)"),
    re.compile(r"(only [^\s,]+ is available and you require [^\s,]+)"),
    re.compile(r"(there is no version of [^\s,]+ and you require [^\s,]+)"),
)
EXTRA_PATH = ("/opt/homebrew/bin", "/usr/local/bin")

Runner = Callable[..., "subprocess.CompletedProcess[str]"]


def template_revision(template_dir: Path) -> str:
    """Short hash of the template's files, or "none" if there are none.

    It depends only on names and contents, so it is the same in a clone, in an
    installed package and in a bundled app (no Git needed).
    """
    if not template_dir.is_dir():
        return "none"
    digest = hashlib.sha256()
    files = sorted(path for path in template_dir.rglob("*") if path.is_file())
    for path in files:
        digest.update(path.relative_to(template_dir).as_posix().encode())
        digest.update(b"\0")
        digest.update(path.read_bytes())
        digest.update(b"\0")
    return digest.hexdigest()[:7] if files else "none"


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

    def docker_running(self) -> bool:
        # `docker info` needs the daemon, so it also fails when Docker is installed
        # but not started. The check only runs when the draft asks for an image push.
        result = self._command(["docker", "info", "--format", "{{.ServerVersion}}"])
        return result is not None and result.returncode == 0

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
