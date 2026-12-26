"""Read and write the user's settings (`local.yaml`, docs/contract.md section 5.1).

Only `yaml.safe_load` and `yaml.safe_dump` are used. A missing file means defaults.
The file is replaced atomically, so a crash never leaves half a file behind.
"""

from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Any

import yaml

from . import osenv
from .draft import APPS
from .errors import RibError
from .fsutil import atomic_write_text
from .messages import LANGUAGES

EDITORS = (osenv.AUTO, *osenv.EDITORS)
TERMINAL_CHOICES = (osenv.AUTO, *osenv.TERMINALS)
SETTINGS_FIELDS = (
    "project_root",
    "editor",
    "terminal",
    "default_apps",
    "python_versions",
    "language",
    "check_updates",
)
_PYTHON_VERSION = re.compile(r"^\d+\.\d+$")


def default_settings() -> dict[str, Any]:
    return {
        "project_root": "~/Developer",
        "editor": "auto",
        "terminal": "auto",
        "default_apps": ["warp", "editor", "finder"],
        "python_versions": ["3.11", "3.12", "3.13", "3.14"],
        "language": "en",
        "check_updates": True,
    }


def default_data_dir() -> Path:
    return osenv.data_dir(osenv.detect(), Path.home(), os.environ)


def default_settings_path() -> Path:
    return default_data_dir() / "local.yaml"


def default_drafts_dir() -> Path:
    return default_data_dir() / "drafts"


def default_recipes_dir() -> Path:
    return default_data_dir() / "recipes"


def _fail(field: str, reason: str) -> RibError:
    return RibError(
        "invalid_settings", f"{field}: {reason}", {"field": field, "reason": reason}
    )


def validate_settings(raw: Any) -> dict[str, Any]:
    """Return complete settings (defaults filled in) or raise `invalid_settings`."""
    if raw is None:
        raw = {}
    if not isinstance(raw, dict):
        raise _fail("settings", "must be an object")
    unknown = sorted(set(raw) - set(SETTINGS_FIELDS), key=str)
    if unknown:
        raise _fail("settings", f"unknown field(s): {', '.join(map(str, unknown))}")

    settings = {**default_settings(), **raw}

    root = settings["project_root"]
    if not isinstance(root, str) or not root.strip() or "\x00" in root:
        raise _fail("project_root", "must be a path")
    if not (root.startswith("~") or Path(root).is_absolute()):
        raise _fail("project_root", "must be absolute or start with ~")

    if settings["editor"] not in EDITORS:
        raise _fail("editor", f"must be one of {', '.join(EDITORS)}")

    if settings["terminal"] not in TERMINAL_CHOICES:
        raise _fail("terminal", f"must be one of {', '.join(TERMINAL_CHOICES)}")

    apps = settings["default_apps"]
    if (
        not isinstance(apps, list)
        or any(app not in APPS for app in apps)
        or len(set(apps)) != len(apps)
    ):
        raise _fail("default_apps", f"only {', '.join(APPS)}, each once")

    versions = settings["python_versions"]
    if (
        not isinstance(versions, list)
        or not versions
        or not all(isinstance(v, str) and _PYTHON_VERSION.match(v) for v in versions)
    ):
        raise _fail("python_versions", "must be a non-empty list like 3.12")

    if settings["language"] not in LANGUAGES:
        raise _fail("language", f"must be one of {', '.join(LANGUAGES)}")

    if not isinstance(settings["check_updates"], bool):
        raise _fail("check_updates", "must be true or false")

    return {field: settings[field] for field in SETTINGS_FIELDS}


def load_settings(path: Path | None = None) -> dict[str, Any]:
    """Read the settings file. A missing file gives the defaults."""
    path = path or default_settings_path()
    try:
        content = path.read_text(encoding="utf-8")
    except FileNotFoundError:
        return default_settings()
    try:
        raw = yaml.safe_load(content)
    except yaml.YAMLError as error:
        raise RibError(
            "invalid_settings",
            "the settings file is not valid YAML",
            {"reason": type(error).__name__},
        ) from error
    return validate_settings(raw)


def save_settings(
    new_values: dict[str, Any], path: Path | None = None
) -> dict[str, Any]:
    """Merge `new_values` into the stored settings, validate, and write atomically."""
    path = path or default_settings_path()
    if not isinstance(new_values, dict):
        raise _fail("settings", "must be an object")
    settings = validate_settings({**load_settings(path), **new_values})
    atomic_write_text(
        path, yaml.safe_dump(settings, sort_keys=False, allow_unicode=True)
    )
    return settings
