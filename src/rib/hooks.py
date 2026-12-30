"""Git hooks without Python: the files in `.githooks/` and how they are turned on
(docs/contract.md, section 5.19). Projects with Python use `pre-commit` instead."""

from __future__ import annotations

from pathlib import Path
from typing import Any

FOLDER = ".githooks"
SCRIPTS = (f"{FOLDER}/pre-commit", f"{FOLDER}/pre-push")
ENABLE = ("git", "config", "core.hooksPath", FOLDER)
ENABLE_COMMAND = " ".join(ENABLE)
PYTHON_ENABLE = (
    "uv",
    "run",
    "pre-commit",
    "install",
    "--allow-missing-config",
    "--hook-type",
    "pre-commit",
    "--hook-type",
    "pre-push",
)
PYTHON_ENABLE_COMMAND = " ".join(PYTHON_ENABLE)


def present(root: Path) -> list[str]:
    """The hook scripts of the project."""
    return [name for name in SCRIPTS if (root / name).is_file()]


def make_executable(root: Path) -> None:
    """Git skips a hook without the executable bit. Links are left alone."""
    for name in present(root):
        path = root / name
        if not path.is_symlink():
            path.chmod(path.stat().st_mode | 0o111)


def record_executable(tools: Any, root: Path, added: list[str]) -> None:
    """Where Git does not see the executable bit of the file system (Windows), a later
    commit would store the new scripts as plain files, and Git on macOS or Linux would
    skip them. Staging them with the bit is the only way to record it."""
    scripts = [name for name in added if name in SCRIPTS]
    if not scripts:
        return
    seen = tools.capture(["git", "config", "--get", "core.filemode"], cwd=root)
    if seen.ok and seen.stdout.strip() == "false":
        tools.capture(["git", "add", "--chmod=+x", "--", *scripts], cwd=root)


def other_hooks(tools: Any, root: Path) -> bool:
    """True if the repository already runs hooks of its own, from any Git config
    or from `.git/hooks`. Turning ours on would silently switch those off."""
    configured = tools.capture(["git", "config", "--get", "core.hooksPath"], cwd=root)
    if configured.ok:
        return configured.stdout.strip() != FOLDER
    where = tools.capture(["git", "rev-parse", "--git-path", "hooks"], cwd=root)
    if not where.ok:
        return True
    folder = root / where.stdout.strip()
    if not folder.is_dir():
        return False
    return any(not item.name.endswith(".sample") for item in folder.iterdir())
