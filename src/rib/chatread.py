"""What a chat may see and do with existing projects (docs/contract.md, 3.4, 3.5).

Off unless the user switches it on. The switch lives in `chat.yaml` next to
`local.yaml`: an older Rib refuses unknown fields in `local.yaml`, and this way it
never sees one. A chat gets no path, no URL and no free text from a project file;
a project is named by an id that is made from its path and a random local secret.
"""

from __future__ import annotations

import hashlib
import re
import secrets
from pathlib import Path
from typing import Any

import yaml

from .backends import BACKENDS
from .draft import ECOSYSTEMS, FRONTEND_ADDONS, FRONTEND_FRAMEWORKS
from .errors import RibError
from .fsutil import atomic_write_text
from .projects import RETROFIT_OPTIONS

FILE_NAME = "chat.yaml"
MAX_PROJECTS = 200
# What the switch allows. 1 (stored without a number, 0.22 and 0.23) was reading only;
# 2 (0.24) was proposing into the inbox. 3 adds running a proposal from a card in the
# chat. Whoever agreed to less has to agree again.
SCOPE = 3
ID_PATTERN = re.compile(r"^p-[0-9a-f]{12}$")
_VERSION = re.compile(r"^\d{1,4}(\.\d{1,4}){1,3}$")
_ADDONS = tuple(addon for backend in BACKENDS.values() for addon in backend.addons)


def _read(settings_path: Path) -> dict[str, Any]:
    """The stored switch. Anything that cannot be read counts as off."""
    try:
        data = yaml.safe_load(
            (settings_path.parent / FILE_NAME).read_text(encoding="utf-8")
        )
    except (OSError, ValueError, yaml.YAMLError):
        return {}
    return data if isinstance(data, dict) else {}


def _allowed(stored: dict[str, Any]) -> bool:
    return stored.get("read_projects") is True and stored.get("scope") == SCOPE


def reading_allowed(settings_path: Path) -> bool:
    return _allowed(_read(settings_path))


def set_reading(settings_path: Path, allowed: bool) -> None:
    stored = _read(settings_path)
    if not allowed and not stored:
        return
    secret = stored.get("secret")
    if not isinstance(secret, str) or len(secret) < 32:
        secret = secrets.token_hex(16)
    atomic_write_text(
        settings_path.parent / FILE_NAME,
        yaml.safe_dump({"read_projects": allowed, "scope": SCOPE, "secret": secret}),
    )


def require_reading(settings_path: Path) -> str:
    """The secret for the ids, or `project_reading_disabled`. Read on every call, so
    the switch works without restarting the chat application."""
    stored = _read(settings_path)
    secret = stored.get("secret")
    if not _allowed(stored) or not isinstance(secret, str):
        raise RibError(
            "project_reading_disabled",
            "Access to existing projects is switched off. The user can switch it on in "
            "the Rib app: Settings, at the bottom, 'Allow chats to see and extend my "
            "projects' (German: 'Chats dürfen meine Projekte sehen und nachrüsten'), "
            "then save. No restart is needed.",
        )
    return secret


def project_id(secret: str, path: str) -> str:
    digest = hashlib.sha256(f"{secret}\0{path}".encode("utf-8", "surrogatepass"))
    return "p-" + digest.hexdigest()[:12]


def public_entry(entry: dict[str, Any], secret: str) -> dict[str, Any]:
    """What a chat may see of a `list_projects` entry. Only the folder name is free
    text; every other value has to be one that Rib knows."""

    def known(values: Any, allowed: Any) -> list[str]:
        return [value for value in values or [] if value in allowed]

    framework = entry.get("frontend_framework")
    version = entry.get("rib_version")
    return {
        "id": project_id(secret, entry["path"]),
        "name": entry["name"],
        "manifest_state": entry["manifest_state"],
        "ecosystems": known(entry.get("ecosystems"), ECOSYSTEMS),
        "frontend_framework": framework if framework in FRONTEND_FRAMEWORKS else None,
        "addons": known(entry.get("addons"), _ADDONS),
        "frontend_addons": known(entry.get("frontend_addons"), FRONTEND_ADDONS),
        "extras": known(entry.get("extras"), RETROFIT_OPTIONS),
        "rib_version": version
        if isinstance(version, str) and _VERSION.match(version)
        else None,
    }
