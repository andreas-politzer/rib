"""The package catalog, built-in recipes and the list of always-included parts.

The data lives in `catalog.json` (texts in English and German). The app gets it as is,
the model gets the English texts only.
"""

from __future__ import annotations

import copy
import json
from collections.abc import Sequence
from functools import cache
from pathlib import Path
from typing import Any

from . import draft as draft_rules
from . import packages
from .frontend import at_least
from .messages import DEFAULT_LANGUAGE, LANGUAGES


@cache
def _data() -> dict[str, Any]:
    return json.loads(
        Path(__file__).with_name("catalog.json").read_text(encoding="utf-8")
    )


def catalog_kinds() -> dict[str, str]:
    """Catalog id -> "runtime" or "dev"."""
    return {entry["id"]: entry["kind"] for entry in _data()["catalog"]}


def catalog_names(language: str) -> dict[str, str]:
    """Package name in the form names are compared in -> catalog id, for one language."""
    return {
        packages.base_name(language, entry.get("package", entry["id"])): entry["id"]
        for entry in _data()["catalog"]
        if entry["ecosystem"] == language
    }


def catalog_entries(ids: Sequence[str]) -> list[dict[str, Any]]:
    """The catalog entries with these ids, in the order given."""
    by_id = {entry["id"]: entry for entry in _data()["catalog"]}
    return [by_id[item] for item in ids if item in by_id]


def catalog_of(ecosystem: str) -> list[dict[str, Any]]:
    """The catalog entries of one language (`frontend` for the frontend)."""
    return [
        entry
        for entry in _data()["catalog"]
        if entry.get("ecosystem", "python") == ecosystem
    ]


def addons() -> list[dict[str, Any]]:
    """The add-ons of the catalog file, as they are written there."""
    return _data()["addons"]


def frontend_addons() -> list[dict[str, Any]]:
    """The frontend add-ons of the catalog file."""
    return _data()["frontend_addons"]


def preset_ids() -> set[str]:
    return {preset["id"] for preset in _data()["presets"]}


def builtin_presets() -> list[dict[str, Any]]:
    return copy.deepcopy(_data()["presets"])


def limits() -> dict[str, Any]:
    return {
        "project_name": {"min": 2, "max": 50},
        "readme_intro_max": draft_rules.MAX_TEXT,
        "description_max": draft_rules.MAX_DESCRIPTION,
        "catalog_packages_max": draft_rules.MAX_CATALOG_PACKAGES,
        "suggested_extra_packages_max": draft_rules.MAX_EXTRA_PACKAGES,
        "extra_packages_max": draft_rules.MAX_ACTIVE_EXTRA,
        "folders_max": draft_rules.MAX_FOLDERS,
        "folders_depth_max": draft_rules.MAX_FOLDER_DEPTH,
    }


def _english(value: Any) -> Any:
    """Replace every `{en, de}` text by its English string."""
    if isinstance(value, dict):
        if set(value) == set(LANGUAGES):
            return value[DEFAULT_LANGUAGE]
        return {key: _english(item) for key, item in value.items()}
    if isinstance(value, list):
        return [_english(item) for item in value]
    return value


def _with_revision(
    presets: list[dict[str, Any]], template_revision: str
) -> list[dict[str, Any]]:
    # Built-in recipes are always current: they carry the revision of the template itself.
    return [
        {**preset, "revision": template_revision, "built_in": True}
        for preset in presets
    ]


DEFAULT_PYTHON = "3.12"


def _default_python(versions: list[str]) -> str:
    """The template default if it is offered, otherwise the first entry."""
    return DEFAULT_PYTHON if DEFAULT_PYTHON in versions else versions[0]


def options_for_app(
    settings: dict[str, Any],
    template_revision: str,
    user_presets: Sequence[dict[str, Any]] = (),
) -> dict[str, Any]:
    """Answer to `get_options` (contract part B). Texts are `{en, de}`."""
    data = copy.deepcopy(_data())
    return {
        "defaults": {
            "target_parent": settings["project_root"],
            "python_version": _default_python(settings["python_versions"]),
            "addons": [],
            "frontend_addons": [],
            "ecosystems": [],
            "frontend_framework": draft_rules.DEFAULT_FRONTEND_FRAMEWORK,
        },
        "backends": data["backends"],
        "addons": data["addons"],
        "frontend_addons": data["frontend_addons"],
        "frontend_frameworks": data["frontend_frameworks"],
        "desktop": data["desktop"],
        "languages": list(LANGUAGES),
        "default_language": DEFAULT_LANGUAGE,
        "catalog": data["catalog"],
        "presets": [
            *_with_revision(data["presets"], template_revision),
            *copy.deepcopy(list(user_presets)),
        ],
        "always_included": data["always_included"],
        "limits": limits(),
        "template_revision": template_revision,
    }


def options_for_model(
    settings: dict[str, Any],
    template_revision: str,
    user_presets: Sequence[dict[str, Any]] = (),
) -> dict[str, Any]:
    """Answer to `get_template_options` (contract part A). Plain English texts.

    The model never sees paths from this machine: no project root, no home folder.
    """
    data = _english(options_for_app(settings, template_revision, user_presets))
    return {
        "python_versions": list(settings["python_versions"]),
        "python_default": data["defaults"]["python_version"],
        "backends": data["backends"],
        "addons": data["addons"],
        "frontend_addons": data["frontend_addons"],
        "frontend_frameworks": data["frontend_frameworks"],
        "desktop": data["desktop"],
        "catalog": data["catalog"],
        "presets": data["presets"],
        "always_included": data["always_included"],
        "limits": data["limits"],
        "template_revision": template_revision,
    }


def node_min(framework: str, frontend_addons: Sequence[str] = ()) -> str:
    """The oldest Node that the framework's tools and the chosen frontend add-ons run
    on: the highest of their minimum versions (a version text)."""
    needs: list[str] = []
    for entry in _data()["frontend_frameworks"]:
        if entry["id"] == framework:
            needs.append(entry["node_min"])
    if not needs:
        raise KeyError(framework)
    for entry in _data()["frontend_addons"]:
        if entry["id"] in frontend_addons and entry["node_min"]:
            needs.append(entry["node_min"])
    highest = needs[0]
    for candidate in needs[1:]:
        if at_least(candidate, highest):
            highest = candidate
    return highest


def backend_node_min(language: str) -> str | None:
    """The oldest Node a backend language runs on, or None if it needs none."""
    for entry in _data()["backends"]:
        if entry["id"] == language:
            return entry["node_min"]
    return None


def project_node_min(
    ecosystems: Sequence[str], framework: str, frontend_addons: Sequence[str] = ()
) -> str:
    """The oldest Node the whole project runs on: the higher of what the backend and
    the frontend need. Without either, the frontend's value (nothing uses it)."""
    backend = next(filter(None, map(backend_node_min, ecosystems)), None)
    if backend is None:
        return node_min(framework, frontend_addons)
    if "frontend" not in ecosystems:
        return backend
    front = node_min(framework, frontend_addons)
    return front if at_least(front, backend) else backend


def backend_rust_min() -> str:
    """The oldest Rust the Rust backend builds with (edition 2024)."""
    entry = next(e for e in _data()["backends"] if e["id"] == "rust")
    return str(entry["rust_min"])


def sqlite_rust_min() -> str:
    """The oldest Rust the SQLite driver of the Rust backend builds with."""
    entry = next(e for e in _data()["backends"] if e["id"] == "rust")
    return str(entry["sqlite_rust_min"])


def backend_go_min() -> str:
    """The oldest Go the Go backend builds with (the `ignore` directive)."""
    entry = next(e for e in _data()["backends"] if e["id"] == "go")
    return str(entry["go_min"])


def backend_java_min() -> str:
    """The Java release the Java backend is built for (a JDK of at least this)."""
    entry = next(e for e in _data()["backends"] if e["id"] == "java")
    return str(entry["java_min"])


def rust_min() -> str:
    """The oldest Rust that the desktop part (Tauri) builds with."""
    return str(_data()["desktop"]["rust_min"])


def addon_labels(addon_ids: Sequence[str]) -> list[str]:
    """English names of the given add-ons (Python or frontend), in the order given."""
    names = {
        entry["id"]: entry["label"]["en"]
        for entry in [*_data()["addons"], *_data()["frontend_addons"]]
    }
    return [names[addon] for addon in addon_ids if addon in names]
