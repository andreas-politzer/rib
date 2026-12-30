"""The user's own recipes: one JSON file per recipe in the data folder.

A recipe is a saved combination of template options, catalog packages and extra folders
(docs/contract.md, section 1.3). It never holds a project name, a repository name, a path
or a command. Built-in recipes live in the catalog and cannot be changed here.
"""

from __future__ import annotations

import json
import re
from collections.abc import Iterator, Mapping
from pathlib import Path
from typing import Any

from . import catalog
from .draft import (
    ECOSYSTEMS,
    MAX_DESCRIPTION,
    TEMPLATE_FIELDS,
    mask_secrets,
    modern_options,
)
from .errors import RibError
from .fsutil import atomic_write_text
from .messages import text
from .names import derive_slug

MAX_NAME = 50
_ID = re.compile(r"^[a-z0-9][a-z0-9-]{0,49}$")
_SETTINGS_KEYS = frozenset({"template_options", "catalog_packages", "folders"})
_FILE_KEYS = frozenset({"id", "name", "description", "revision", "settings"})


class _Ids:
    """A live view of all recipe ids, so a recipe saved later is accepted at once."""

    def __init__(self, book: RecipeBook) -> None:
        self._book = book

    def _all(self) -> set[str]:
        return catalog.preset_ids() | {r["id"] for r in self._book.user_recipes()}

    def __contains__(self, item: object) -> bool:
        return item in self._all()

    def __iter__(self) -> Iterator[str]:
        return iter(sorted(self._all()))

    def __len__(self) -> int:
        return len(self._all())


def _fail(code: str, **details: Any) -> RibError:
    return RibError(code, text(f"error.{code}"), details)


def _same_settings(left: Any, right: Mapping[str, Any]) -> bool:
    """Whether a stored recipe holds exactly these settings (order does not matter)."""
    if not isinstance(left, Mapping):
        return False
    return (
        left.get("template_options") == right["template_options"]
        and sorted(left.get("catalog_packages", []))
        == sorted(right["catalog_packages"])
        and sorted(left.get("frontend_catalog_packages", []))
        == sorted(right.get("frontend_catalog_packages", []))
        and sorted(left.get("folders", [])) == sorted(right["folders"])
        and sorted(left.get("ecosystems", [])) == sorted(right["ecosystems"])
    )


def _clean_text(value: Any, field: str, limit: int, *, required: bool) -> str:
    if not isinstance(value, str):
        raise RibError(
            "invalid_text",
            f"{field}: must be text",
            {"field": field, "reason": "must be text"},
        )
    value = value.strip()
    reason = None
    if required and not value:
        reason = "is empty"
    elif len(value) > limit:
        reason = f"longer than {limit} characters"
    elif any(ord(char) < 32 for char in value):
        reason = "contains control characters"
    elif mask_secrets(value) != value:
        reason = "looks like a credential and is not accepted"
    if reason:
        raise RibError(
            "invalid_text", f"{field}: {reason}", {"field": field, "reason": reason}
        )
    return value


def _valid_ecosystems(value: Any) -> bool:
    return (
        isinstance(value, list)
        and bool(value)
        and all(item in ECOSYSTEMS for item in value)
    )


def _valid_file(data: Any, recipe_id: str) -> bool:
    if not isinstance(data, dict) or set(data) != _FILE_KEYS or data["id"] != recipe_id:
        return False
    settings = data["settings"]
    return (
        isinstance(data["name"], str)
        and isinstance(data["description"], str)
        and isinstance(data["revision"], str)
        and isinstance(settings, dict)
        and set(settings) - {"ecosystems", "frontend_catalog_packages"}
        == _SETTINGS_KEYS
        and isinstance(settings.get("frontend_catalog_packages", []), list)
        and _valid_ecosystems(settings.get("ecosystems", ["python"]))
        and isinstance(settings["template_options"], dict)
        and isinstance(settings["catalog_packages"], list)
        and isinstance(settings["folders"], list)
    )


class RecipeBook:
    def __init__(self, root: Path) -> None:
        self.root = root

    @property
    def ids(self) -> _Ids:
        return _Ids(self)

    # --- reading ---------------------------------------------------------------

    def user_recipes(self) -> list[dict[str, Any]]:
        """All readable recipe files. A broken file is skipped, never an error."""
        found = []
        for path in sorted(self.root.glob("*.json")):
            if not _ID.fullmatch(path.stem):
                continue
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
            if _valid_file(data, path.stem):
                settings = data["settings"]
                # Recipes from before the frontend part are Python recipes.
                settings.setdefault("ecosystems", ["python"])
                settings["template_options"] = modern_options(
                    settings["template_options"]
                )
                found.append(data)
        return found

    def presets(self) -> list[dict[str, Any]]:
        """User recipes in the form of `get_options` (with settings)."""
        return [{**recipe, "built_in": False} for recipe in self.user_recipes()]

    def listing(self, template_revision: str) -> list[dict[str, Any]]:
        """Answer to `list_recipes`: built-in recipes first, then the user's own."""
        built_in = [
            {
                "id": preset["id"],
                "name": preset["name"],
                "description": preset["description"],
                "revision": template_revision,
                "built_in": True,
            }
            for preset in catalog.builtin_presets()
        ]
        own = [
            {key: recipe[key] for key in ("id", "name", "description", "revision")}
            | {"built_in": False}
            for recipe in self.user_recipes()
        ]
        return built_in + own

    def revisions(self, template_revision: str) -> dict[str, str]:
        found = {recipe_id: template_revision for recipe_id in catalog.preset_ids()}
        found.update({r["id"]: r["revision"] for r in self.user_recipes()})
        return found

    # --- changing --------------------------------------------------------------

    def save(
        self,
        name: str,
        description: str,
        draft: dict[str, Any],
        template_revision: str,
    ) -> dict[str, Any]:
        name = _clean_text(name, "name", MAX_NAME, required=True)
        description = _clean_text(
            description, "description", MAX_DESCRIPTION, required=False
        )
        recipe_id = derive_slug(name)
        if recipe_id in catalog.preset_ids() or self._path(recipe_id).exists():
            raise _fail("recipe_exists", recipe_id=recipe_id)
        options = draft["template_options"]
        settings = {
            "template_options": {key: options[key] for key in sorted(TEMPLATE_FIELDS)},
            "catalog_packages": list(draft["catalog_packages"]),
            "folders": list(draft["folders"]),
            "ecosystems": list(draft["ecosystems"]),
        }
        # Only when chosen: an older Rib skips recipes with keys it does not know.
        if draft["frontend_catalog_packages"]:
            settings["frontend_catalog_packages"] = list(
                draft["frontend_catalog_packages"]
            )
        for other in self.user_recipes():
            if _same_settings(other.get("settings"), settings):
                raise _fail(
                    "recipe_same_settings",
                    recipe_id=other["id"],
                    name=other.get("name"),
                )
        data = {
            "id": recipe_id,
            "name": name,
            "description": description,
            "revision": template_revision,
            "settings": settings,
        }
        self._write(recipe_id, data)
        return {"recipe_id": recipe_id, "revision": template_revision}

    def rename(self, recipe_id: str, name: str, description: str) -> dict[str, Any]:
        data = self._existing(recipe_id)
        data["name"] = _clean_text(name, "name", MAX_NAME, required=True)
        data["description"] = _clean_text(
            description, "description", MAX_DESCRIPTION, required=False
        )
        self._write(recipe_id, data)
        return {"recipe_id": recipe_id}

    def delete(self, recipe_id: str) -> dict[str, Any]:
        self._existing(recipe_id)
        self._path(recipe_id).unlink(missing_ok=True)
        return {"recipe_id": recipe_id}

    # --- helpers ---------------------------------------------------------------

    def _path(self, recipe_id: str) -> Path:
        if not _ID.fullmatch(recipe_id):
            raise _fail("recipe_not_found", recipe_id=recipe_id[:50])
        return self.root / f"{recipe_id}.json"

    def _existing(self, recipe_id: str) -> dict[str, Any]:
        if recipe_id in catalog.preset_ids():
            raise _fail("recipe_built_in", recipe_id=recipe_id)
        for recipe in self.user_recipes():
            if recipe["id"] == recipe_id:
                return recipe
        raise _fail("recipe_not_found", recipe_id=recipe_id[:50])

    def _write(self, recipe_id: str, data: dict[str, Any]) -> None:
        self.root.mkdir(parents=True, exist_ok=True)
        atomic_write_text(
            self._path(recipe_id), json.dumps(data, indent=2, ensure_ascii=False) + "\n"
        )
