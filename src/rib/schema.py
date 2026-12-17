"""The JSON Schema of a draft, for the model (contract 3.1, field `schema`).

It restates the rules of `draft.py` in a form a model can read. A test keeps the
two in step: same fields, same limits, same lists of allowed values.
"""

from __future__ import annotations

from collections.abc import Collection
from typing import Any

from . import draft as rules

FOLDER_PATTERN = r"^[a-z0-9_-]+(/[a-z0-9_-]+){0,2}$"
REPO_PATTERN = r"^[A-Za-z0-9._-]{1,100}$"
EXTRA_PACKAGE_PATTERN = r"^[A-Za-z0-9][A-Za-z0-9._\-\[\],<>=!~]*$"
VERSION_PATTERN = r"^\d+\.\d+$"


def draft_schema(
    catalog_ids: Collection[str],
    preset_ids: Collection[str],
    python_versions: Collection[str],
) -> dict[str, Any]:
    boolean = {"type": "boolean", "default": False}
    return {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "title": "Rib project draft",
        "description": (
            "A form for a new project. The user checks it on a review page and "
            "decides; nothing is created from here."
        ),
        "type": "object",
        "additionalProperties": False,
        "required": ["ecosystem", "project_name", "template_options", "github"],
        "properties": {
            "ecosystem": {"enum": ["python"], "default": "python"},
            "based_on_preset": {
                "description": "ID of a recipe. Fields in the draft override the recipe.",
                "enum": [*sorted(preset_ids), None],
                "default": None,
            },
            "project_name": {
                "description": (
                    "Human name of the project. The folder, package and repository "
                    "names are derived from it."
                ),
                "type": "string",
                "minLength": 2,
                "maxLength": 50,
            },
            "readme_intro": {
                "description": "Plain text for the README (no Markdown headings).",
                "type": "string",
                "maxLength": rules.MAX_TEXT,
                "default": "",
            },
            "template_options": {
                "type": "object",
                "additionalProperties": False,
                "properties": {
                    "python_version": {
                        "description": "Omit to use the default.",
                        "enum": [*sorted(python_versions), None],
                        "default": None,
                    },
                    "ci": {**boolean, "description": "GitHub Actions workflow."},
                    "dockerfile": {
                        **boolean,
                        "description": "Dockerfile and .dockerignore.",
                    },
                    "agents_md": {
                        **boolean,
                        "description": "AGENTS.md with project rules for coding models.",
                    },
                },
            },
            "catalog_packages": {
                "description": (
                    "Packages from the curated catalog, by id. Nothing else is "
                    "ever installed."
                ),
                "type": "array",
                "items": {"enum": sorted(catalog_ids)},
                "uniqueItems": True,
                "maxItems": rules.MAX_CATALOG_PACKAGES,
                "default": [],
            },
            "suggested_extra_packages": {
                "description": (
                    "Names of packages outside the catalog. They stay inactive; "
                    "the user decides. No URLs, no 'git+', no options."
                ),
                "type": "array",
                "items": {
                    "type": "string",
                    "pattern": EXTRA_PACKAGE_PATTERN,
                    "maxLength": rules.MAX_ITEM_TEXT,
                },
                "maxItems": rules.MAX_EXTRA_PACKAGES,
                "default": [],
            },
            "folders": {
                "description": (
                    "Extra empty folders (each gets a .gitkeep). Relative paths with "
                    "a-z, 0-9, _ and -, at most three levels. Not allowed as first "
                    f"part: {', '.join(sorted(rules.FORBIDDEN_FOLDER_ROOTS))}."
                ),
                "type": "array",
                "items": {"type": "string", "pattern": FOLDER_PATTERN},
                "uniqueItems": True,
                "maxItems": rules.MAX_FOLDERS,
                "default": [],
            },
            "github": {
                "type": "object",
                "additionalProperties": False,
                "properties": {
                    "create": {
                        **boolean,
                        "description": (
                            "Create a GitHub repository. If false, all other "
                            "github fields are ignored."
                        ),
                    },
                    "repo_name": {
                        "description": "Omit to use the name derived from project_name.",
                        "type": "string",
                        "pattern": REPO_PATTERN,
                    },
                    "visibility": {
                        "enum": list(rules.VISIBILITIES),
                        "default": "private",
                    },
                    "license": {
                        "description": "Required when visibility is public.",
                        "enum": [*rules.LICENSES, None],
                        "default": None,
                    },
                    "description": {
                        "description": "One sentence for GitHub and the README.",
                        "type": "string",
                        "maxLength": rules.MAX_DESCRIPTION,
                        "default": "",
                    },
                    "push": {
                        "description": (
                            "Push the first commit. Default: true for private, "
                            "false for public."
                        ),
                        "type": "boolean",
                    },
                },
                "if": {
                    "properties": {"visibility": {"const": "public"}},
                    "required": ["visibility"],
                },
                "then": {"required": ["license"]},
            },
            "docker_push": {
                "description": (
                    "Build the image and push it to ghcr.io. Needs "
                    "template_options.dockerfile and github.create."
                ),
                "type": "boolean",
                "default": False,
            },
            "apps_to_open": {
                "description": "Apps to open afterwards. Omit to use the user's default.",
                "oneOf": [
                    {
                        "type": "array",
                        "items": {"enum": list(rules.APPS)},
                        "uniqueItems": True,
                    },
                    {"type": "null"},
                ],
                "default": None,
            },
        },
        "allOf": [
            {
                "if": {
                    "properties": {"docker_push": {"const": True}},
                    "required": ["docker_push"],
                },
                "then": {
                    "properties": {
                        "template_options": {
                            "properties": {"dockerfile": {"const": True}},
                            "required": ["dockerfile"],
                        },
                        "github": {
                            "properties": {"create": {"const": True}},
                            "required": ["create"],
                        },
                    }
                },
            }
        ],
    }
