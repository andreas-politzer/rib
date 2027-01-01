"""The JSON Schema of a draft, for the model (contract 3.1, field `schema`).

It restates the rules of `draft.py` in a form a model can read. A test keeps the
two in step: same fields, same limits, same lists of allowed values.
"""

from __future__ import annotations

from collections.abc import Collection
from typing import Any

from . import draft as rules
from .packages import EXTRA_PATTERNS

FOLDER_PATTERN = r"^[a-z0-9_-]+(/[a-z0-9_-]+){0,2}$"
REPO_PATTERN = r"^[A-Za-z0-9._-]{1,100}$"
# Any of the backend languages: the draft check then applies the rule of the project's one.
EXTRA_PACKAGE_PATTERN = "|".join(
    f"(?:{pattern})" for pattern in EXTRA_PATTERNS.values()
)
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
        "required": ["ecosystems", "project_name", "template_options", "github"],
        "properties": {
            "ecosystems": {
                "description": (
                    "The parts of the project: 'python', 'node', 'rust', 'go', 'java' or 'kotlin' (the backend "
                    "language, at most one; 'node' is TypeScript on Node.js), "
                    "'frontend' (React and "
                    "TypeScript), 'desktop' (a Tauri desktop app around the "
                    "frontend, needs 'frontend'). At least one."
                ),
                "type": "array",
                "items": {"enum": list(rules.ECOSYSTEMS)},
                "minItems": 1,
                "uniqueItems": True,
                "default": ["python"],
            },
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
                    "addons": {
                        "description": (
                            "Optional add-ons on top of the plain backend; each one brings "
                            "its own code, tests and the packages it needs. "
                            "'mcp_server': MCP server with an example tool and a start "
                            "test, started with <slug>-mcp. 'api': small FastAPI "
                            "service with /health, started with <slug>-api. "
                            "'hono' (only with 'node'): small Hono API with /health, "
                            "started with npm start. "
                            "'axum' (only with 'rust'): small axum API with /health, "
                            "started with cargo run --bin api. "
                            "'nethttp' (only with 'go'): small API with /health on the "
                            "standard library, started with go run ./cmd/api. "
                            "'javalin' (only with 'java'): small Javalin API with "
                            "/health, started with ./gradlew api. "
                            "'ktor' (only with 'kotlin'): small Ktor API with "
                            "/health, started with ./gradlew api. "
                            "Omit for a plain backend."
                        ),
                        "type": "array",
                        "items": {"enum": list(rules.ADDONS)},
                        "uniqueItems": True,
                        "default": [],
                    },
                    "frontend_addons": {
                        "description": (
                            "Only with the frontend part. Extra parts of the "
                            "frontend: 'react_router' or 'vue_router' (several pages "
                            "with links, only for their framework), 'tailwind' "
                            "(Tailwind CSS), 'tanstack_query' (loading and "
                            "caching server data), 'playwright' (end-to-end "
                            "tests in a real browser). Omit for the plain "
                            "framework."
                        ),
                        "type": "array",
                        "items": {"enum": list(rules.FRONTEND_ADDONS)},
                        "uniqueItems": True,
                        "default": [],
                    },
                    "frontend_framework": {
                        "description": (
                            "Only with the frontend part. Omit to use the default."
                        ),
                        "enum": [*rules.FRONTEND_FRAMEWORKS, None],
                        "default": None,
                    },
                    "desktop_identifier": {
                        "description": (
                            "Only with the desktop part. The app identifier "
                            "(reverse domain, for example com.example.my-app). "
                            "Omit to derive it from the project name."
                        ),
                        "type": ["string", "null"],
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
                    "precommit": {
                        **boolean,
                        "description": (
                            "Pre-commit hooks: Ruff on every commit, the tests "
                            "before every push. Installed in the new Git repository."
                        ),
                    },
                    "dependabot": {
                        **boolean,
                        "description": (
                            "Dependabot configuration (.github/dependabot.yml): "
                            "weekly pull requests for new versions of dependencies."
                        ),
                    },
                    "postgres": {
                        **boolean,
                        "description": (
                            "A Postgres database for the backend: compose.yaml, "
                            "DATABASE_URL in .env.example, the driver, a connection "
                            "file and a test. Needs a backend part."
                        ),
                    },
                    "sqlite": {
                        **boolean,
                        "description": (
                            "A SQLite database in a local file for the backend: "
                            "SQLITE_PATH in .env.example, a connection file and a "
                            "test. No server. Needs a backend part; can be combined "
                            "with postgres."
                        ),
                    },
                },
            },
            "catalog_packages": {
                "description": (
                    "Packages from the curated catalog, by id. Nothing else is "
                    "ever installed."
                ),
                "type": "array",
                "items": {
                    "enum": sorted(
                        i for i in catalog_ids if i not in rules.FRONTEND_PACKAGES
                    )
                },
                "uniqueItems": True,
                "maxItems": rules.MAX_CATALOG_PACKAGES,
                "default": [],
            },
            "frontend_catalog_packages": {
                "description": (
                    "Packages for the frontend part from the curated catalog, by id "
                    "(entries with ecosystem 'frontend'). Each entry lists the "
                    "frameworks it works with. Needs the frontend part."
                ),
                "type": "array",
                "items": {
                    "enum": sorted(
                        i for i in catalog_ids if i in rules.FRONTEND_PACKAGES
                    )
                },
                "uniqueItems": True,
                "maxItems": rules.MAX_CATALOG_PACKAGES,
                "default": [],
            },
            "suggested_extra_packages": {
                "description": (
                    "Names of packages outside the catalog. They stay inactive; "
                    "the user decides. No URLs, no 'git+', no options. Java and "
                    "Kotlin: group:artifact or group:artifact:version."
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
                        "description": "The license file of the new project, also without a repository. "
                        "Required when visibility is public.",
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
            "docker_build": {
                "description": (
                    "Build the Docker image on this computer. Needs "
                    "template_options.dockerfile. Implied by docker_push."
                ),
                "type": "boolean",
                "default": False,
            },
            "docker_push": {
                "description": (
                    "Upload the image: ghcr.io (needs github.create) and/or "
                    "dockerhub (needs docker_hub_user). Needs "
                    "template_options.dockerfile."
                ),
                "type": "array",
                "items": {"enum": list(rules.DOCKER_TARGETS)},
                "uniqueItems": True,
                "default": [],
            },
            "docker_hub_user": {
                "description": (
                    "Docker Hub name, 4 to 30 lowercase letters and digits. "
                    "Required for docker_push with dockerhub."
                ),
                "type": "string",
                "pattern": "^([a-z0-9]{4,30})?$",
                "default": "",
            },
            "apps_to_open": {
                "description": "Apps to open after generating; set only if the user "
                "asked. If omitted, a card in the chat opens nothing, and generating "
                "in the Rib app uses the setting there.",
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
                    "properties": {"docker_push": {"minItems": 1}},
                    "required": ["docker_push"],
                },
                "then": {
                    "properties": {
                        "template_options": {
                            "properties": {"dockerfile": {"const": True}},
                            "required": ["dockerfile"],
                        }
                    }
                },
            },
            {
                "if": {
                    "properties": {"docker_build": {"const": True}},
                    "required": ["docker_build"],
                },
                "then": {
                    "properties": {
                        "template_options": {
                            "properties": {"dockerfile": {"const": True}},
                            "required": ["dockerfile"],
                        }
                    }
                },
            },
            {
                "if": {
                    "properties": {"docker_push": {"contains": {"const": "ghcr"}}},
                    "required": ["docker_push"],
                },
                "then": {
                    "properties": {
                        "github": {
                            "properties": {"create": {"const": True}},
                            "required": ["create"],
                        }
                    }
                },
            },
            {
                "if": {
                    "properties": {"docker_push": {"contains": {"const": "dockerhub"}}},
                    "required": ["docker_push"],
                },
                "then": {"required": ["docker_hub_user"]},
            },
        ],
    }
