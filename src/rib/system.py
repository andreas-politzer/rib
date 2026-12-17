"""The real `Environment`: looks at this Mac, read-only.

It starts only a few fixed programs (`git config`, `gh auth status`), always as a list of
arguments without a shell, with a time limit, and never keeps or returns what they print.
"""

from __future__ import annotations

import hashlib
import os
import subprocess
from collections.abc import Callable, Collection, Mapping
from pathlib import Path
from typing import Any

from .errors import RibError
from .names import Names
from .render import DEFAULT_TEMPLATE_DIR, preview_tree

APP_BUNDLES = {
    "warp": ("Warp.app",),
    "docker": ("Docker.app",),
}
EDITOR_BUNDLES = {
    "codium": ("VSCodium.app",),
    "code": ("Visual Studio Code.app",),
    "cursor": ("Cursor.app",),
}
COMMAND_TIMEOUT_SECONDS = 10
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
        editor: str = "codium",
        template_revision: str = "none",
        preset_revisions: Mapping[str, str] | None = None,
        run: Runner = subprocess.run,
        application_dirs: Collection[Path] | None = None,
        template_dir: Path = DEFAULT_TEMPLATE_DIR,
    ) -> None:
        self.project_root = project_root
        self.catalog = catalog
        self.preset_ids = preset_ids
        self.default_apps = default_apps
        self._editor = editor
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

    def app_available(self, app: str) -> bool:
        if app == "finder":
            return True
        if app == "editor":
            bundles = EDITOR_BUNDLES.get(self._editor, ())
        else:
            bundles = APP_BUNDLES.get(app, ())
        return any(
            (folder / bundle).exists()
            for folder in self._application_dirs
            for bundle in bundles
        )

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
        env["PATH"] = os.pathsep.join([*EXTRA_PATH, env.get("PATH", "")])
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
