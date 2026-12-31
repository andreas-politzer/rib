"""Validate and normalise project drafts.

Rules: docs/contract.md, sections 1 and 7. Pure functions, standard library only.
Nothing here touches the disk, Git or the network.
"""

from __future__ import annotations

import re
from collections.abc import Collection, Mapping
from typing import Any, NoReturn

from .backends import BACKENDS, PYTHON, addon_backend, backend_of
from .errors import RibError
from .names import default_desktop_identifier, derive_names
from .packages import base_name, belongs, valid_extra

MAX_TEXT = 2000
MAX_PROJECT_NAME = 50
MAX_DESCRIPTION = 200
MAX_ITEM_TEXT = 100
MAX_CATALOG_PACKAGES = 50
MAX_EXTRA_PACKAGES = 10
MAX_ACTIVE_EXTRA = 20
MAX_FOLDERS = 20
MAX_FOLDER_DEPTH = 3

ECOSYSTEMS = (*BACKENDS, "frontend", "desktop")
FRONTEND_FRAMEWORKS = ("react", "vue", "svelte")
DEFAULT_FRONTEND_FRAMEWORK = "react"
# Add-ons of the frontend part (docs/contract.md, section 1.5): id -> the frameworks
# they work with. The texts live in catalog.json; a test keeps both in step.
FRONTEND_ADDONS: dict[str, tuple[str, ...]] = {
    "react_router": ("react",),
    "vue_router": ("vue",),
    "tailwind": ("react", "vue", "svelte"),
    "tanstack_query": ("react", "vue", "svelte"),
    "playwright": ("react", "vue", "svelte"),
}
# Catalog packages of the frontend part (contract 1.12): id -> the frameworks they work
# with. The texts live in catalog.json; a test keeps both in step.
FRONTEND_PACKAGES: dict[str, tuple[str, ...]] = {
    "web:zod": FRONTEND_FRAMEWORKS,
    "web:date-fns": FRONTEND_FRAMEWORKS,
    "web:clsx": FRONTEND_FRAMEWORKS,
    "web:zustand": ("react",),
    "web:react-hook-form": ("react",),
    "web:lucide-react": ("react",),
    "web:pinia": ("vue",),
    "web:lucide-vue": ("vue",),
    "web:vueuse": ("vue",),
    "web:lucide-svelte": ("svelte",),
}
# The old single value `ecosystem` is still read (as ["python"]) but never written.
LEGACY_TOP_LEVEL_FIELDS = frozenset({"ecosystem"})
TOP_LEVEL_FIELDS = frozenset(
    {
        "ecosystems",
        "based_on_preset",
        "project_name",
        "readme_intro",
        "template_options",
        "catalog_packages",
        "suggested_extra_packages",
        "extra_packages",
        "frontend_catalog_packages",
        "frontend_extra_packages",
        "folders",
        "github",
        "docker_build",
        "docker_push",
        "docker_hub_user",
        "apps_to_open",
    }
)
# Only a person in the app may set these. A chat can suggest packages, never activate them.
APP_ONLY_FIELDS = frozenset({"extra_packages", "frontend_extra_packages"})
TEMPLATE_FIELDS = frozenset(
    {
        "python_version",
        "addons",
        "ci",
        "dockerfile",
        "agents_md",
        "precommit",
        "dependabot",
        "postgres",
        "sqlite",
        "frontend_framework",
        "frontend_addons",
        "desktop_identifier",
    }
)
# Drafts and recipes from Rib 0.4.0 still carry `kind`. It is translated, never rejected.
LEGACY_TEMPLATE_FIELDS = frozenset({"kind"})
# Add-ons on top of a plain backend (docs/contract.md, section 1.4). The texts live in
# catalog.json; a test keeps both in step. An add-on may bring catalog packages that
# are always installed (npm packages come with the template instead).
ADDONS = tuple(addon for entry in BACKENDS.values() for addon in entry.addons)
ADDON_AUTO_PACKAGES: dict[str, tuple[str, ...]] = {
    "mcp_server": ("mcp",),
    "api": ("fastapi", "uvicorn", "httpx2"),
    "hono": (),
    "axum": (),
    "nethttp": (),
    "javalin": (),
    "ktor": (),
}
LEGACY_KINDS: dict[str, tuple[str, ...]] = {
    "app": (),
    "data_ml": (),
    "mcp_server": ("mcp_server",),
    "api": ("api",),
}
GITHUB_FIELDS = frozenset(
    {"create", "repo_name", "visibility", "license", "description", "push"}
)
VISIBILITIES = ("private", "public")
LICENSES = ("MIT", "Apache-2.0", "GPL-3.0", "none")
APPS = ("warp", "editor", "finder", "docker")
DOCKER_TARGETS = ("ghcr", "dockerhub")
FORBIDDEN_FOLDER_ROOTS = frozenset({".git", ".github", ".venv", "src", "tests"})

_SECRET_PATTERNS = (
    re.compile(r"gh[pousr]_[A-Za-z0-9]{10,}"),
    re.compile(r"github_pat_[A-Za-z0-9_]{10,}"),
    re.compile(r"(?<![A-Za-z0-9])sk-[A-Za-z0-9_-]{16,}"),
)
MASK = "[hidden]"


def mask_secrets(text: str) -> str:
    """Replace anything that looks like an access token (used for program output)."""
    for pattern in _SECRET_PATTERNS:
        text = pattern.sub(MASK, text)
    return text


_FOLDER_SEGMENT = re.compile(r"^[a-z0-9_-]+$")
_PYTHON_VERSION = re.compile(r"^\d+\.\d+$")
# One part of the app identifier: starts with a letter, no hyphen at either end.
_IDENTIFIER_PART = re.compile(r"^[a-z]([a-z0-9-]*[a-z0-9])?$")
TAURI_DEFAULT_IDENTIFIER = "com.tauri.dev"
MAX_IDENTIFIER = 100
_REPO_NAME = re.compile(r"^[A-Za-z0-9._-]{1,100}$")
_HUB_NAME = re.compile(r"^[a-z0-9]{4,30}$")


def _fail(
    code: str, field: str, reason: str, reason_key: str | None = None
) -> NoReturn:
    """`reason_key` is an optional message key the app can translate (contract 1.3)."""
    details = {"field": field, "reason": reason}
    if reason_key is not None:
        details["reason_key"] = reason_key
    raise RibError(code, f"{field}: {reason}", details)


def _scan_secrets(value: Any, path: str) -> None:
    if isinstance(value, str):
        if any(pattern.search(value) for pattern in _SECRET_PATTERNS):
            _fail("invalid_text", path, "looks like a credential and is not accepted")
    elif isinstance(value, list):
        for index, item in enumerate(value):
            _scan_secrets(item, f"{path}[{index}]")
    elif isinstance(value, dict):
        for key, item in value.items():
            _scan_secrets(item, f"{path}.{key}")


def _text(value: Any, field: str, max_len: int) -> str:
    if not isinstance(value, str):
        _fail("invalid_draft", field, "must be text")
    if len(value) > max_len:
        _fail("invalid_text", field, f"longer than {max_len} characters")
    if any(ord(char) < 32 and char not in "\n\r\t" for char in value):
        _fail("invalid_text", field, "contains control characters")
    return value


def _line(value: Any, field: str, max_len: int) -> str:
    """One line of text. It becomes a heading or a single line in the new project's
    files (README, AGENTS.md), so it must not be able to start a section of its own."""
    text = _text(value, field, max_len)
    if text and text.splitlines() != [text] or "\t" in text:
        _fail("invalid_text", field, "must be a single line")
    return text


def _object(value: Any, field: str, allowed: frozenset[str]) -> dict[str, Any]:
    if value is None:
        return {}
    if not isinstance(value, dict):
        _fail("invalid_draft", field, "must be an object")
    unknown = sorted(set(value) - allowed)
    if unknown:
        _fail(
            "invalid_draft", field, f"unknown field(s): {', '.join(map(str, unknown))}"
        )
    return value


def _bool(obj: dict[str, Any], key: str, default: bool, field: str) -> bool:
    value = obj.get(key, default)
    if not isinstance(value, bool):
        _fail("invalid_draft", f"{field}.{key}", "must be true or false")
    return value


def _string_list(value: Any, field: str, max_items: int) -> list[str]:
    if value is None:
        return []
    if not isinstance(value, list):
        _fail("invalid_draft", field, "must be a list")
    if len(value) > max_items:
        _fail("invalid_draft", field, f"more than {max_items} entries")
    return [
        _text(item, f"{field}[{index}]", MAX_ITEM_TEXT)
        for index, item in enumerate(value)
    ]


def addons_of(options: Any) -> list[str]:
    """The add-ons of template options, with the old `kind` translated. Never raises."""
    if not isinstance(options, dict):
        return []
    chosen: set[str] = set()
    raw = options.get("addons")
    if isinstance(raw, list):
        chosen.update(item for item in raw if isinstance(item, str) and item in ADDONS)
    kind = options.get("kind")
    if isinstance(kind, str):
        chosen.update(LEGACY_KINDS.get(kind, ()))
    return [addon for addon in ADDONS if addon in chosen]


def modern_options(options: dict[str, Any]) -> dict[str, Any]:
    """Template options in today's form: `kind` becomes `addons`."""
    return {
        **{key: value for key, value in options.items() if key != "kind"},
        "addons": addons_of(options),
    }


def _addons(obj: dict[str, Any]) -> list[str]:
    chosen: set[str] = set()
    raw = obj.get("addons")
    if raw is not None:
        for item in _string_list(raw, "template_options.addons", 16):
            if item not in ADDONS:
                _fail(
                    "invalid_draft",
                    "template_options.addons",
                    f"'{item}' is not one of: {', '.join(ADDONS)}",
                )
            chosen.add(item)
    kind = obj.get("kind")
    if kind is not None:
        if kind not in LEGACY_KINDS:
            _fail(
                "invalid_draft",
                "template_options.kind",
                f"must be one of: {', '.join(LEGACY_KINDS)}",
            )
        chosen.update(LEGACY_KINDS[kind])
    return [addon for addon in ADDONS if addon in chosen]


def _with_addon_packages(addons: list[str], chosen: list[str]) -> list[str]:
    """The packages the add-ons always need come first; nothing is listed twice."""
    auto = [pkg for addon in addons for pkg in ADDON_AUTO_PACKAGES[addon]]
    auto = list(dict.fromkeys(auto))
    return [*auto, *(item for item in chosen if item not in auto)]


def _frontend_addons(
    obj: dict[str, Any], ecosystems: list[str] | None, framework: str | None
) -> list[str]:
    raw = obj.get("frontend_addons")
    if raw is None:
        return []
    items = _string_list(raw, "template_options.frontend_addons", 16)
    if items and "frontend" not in (ecosystems or ["python"]):
        _fail(
            "invalid_draft",
            "template_options.frontend_addons",
            "only applies to the frontend part",
            "draft.option_needs_frontend",
        )
    for item in items:
        if item not in FRONTEND_ADDONS:
            _fail(
                "invalid_draft",
                "template_options.frontend_addons",
                f"'{item}' is not one of: {', '.join(FRONTEND_ADDONS)}",
            )
        if framework and framework not in FRONTEND_ADDONS[item]:
            _fail(
                "invalid_draft",
                "template_options.frontend_addons",
                f"'{item}' does not work with {framework}",
            )
    return [addon for addon in FRONTEND_ADDONS if addon in items]


def is_desktop_identifier(value: str) -> bool:
    parts = value.split(".")
    return (
        len(value) <= MAX_IDENTIFIER
        and len(parts) >= 2
        and all(_IDENTIFIER_PART.fullmatch(part) for part in parts)
        and value != TAURI_DEFAULT_IDENTIFIER
    )


def _desktop_identifier(
    obj: dict[str, Any], ecosystems: list[str] | None, slug: str
) -> str | None:
    """The app identifier of the desktop part (contract 1.7): given, or derived from
    the slug. Without the desktop part there is none."""
    raw = obj.get("desktop_identifier")
    if "desktop" not in (ecosystems or []):
        if raw:
            _fail(
                "invalid_draft",
                "template_options.desktop_identifier",
                "only applies to the desktop part",
                "draft.option_needs_desktop",
            )
        return None
    if raw is None or raw == "":
        return default_desktop_identifier(slug)
    value = _text(raw, "template_options.desktop_identifier", MAX_IDENTIFIER)
    if not is_desktop_identifier(value):
        _fail(
            "invalid_draft",
            "template_options.desktop_identifier",
            "must look like com.example.my-app (lower case letters, digits, "
            "hyphens; every part starts with a letter)",
            "draft.desktop_identifier_invalid",
        )
    return value


def _template_options(
    value: Any, ecosystems: list[str] | None = None, slug: str = "app"
) -> dict[str, Any]:
    obj = _object(value, "template_options", TEMPLATE_FIELDS | LEGACY_TEMPLATE_FIELDS)
    version = obj.get("python_version")
    if version is not None:
        version = _text(version, "template_options.python_version", 10)
        if not _PYTHON_VERSION.fullmatch(version):
            _fail(
                "invalid_draft",
                "template_options.python_version",
                "must look like 3.12",
            )
    framework = obj.get("frontend_framework")
    if framework is not None:
        framework = _text(framework, "template_options.frontend_framework", 20)
    if "frontend" in (ecosystems or ["python"]):
        framework = framework or DEFAULT_FRONTEND_FRAMEWORK
        if framework not in FRONTEND_FRAMEWORKS:
            _fail(
                "invalid_draft",
                "template_options.frontend_framework",
                f"'{framework}' is not supported",
            )
    elif framework:
        _fail(
            "invalid_draft",
            "template_options.frontend_framework",
            "only applies to the frontend part",
            "draft.option_needs_frontend",
        )
    return {
        "python_version": version,
        "addons": _addons(obj),
        "frontend_addons": _frontend_addons(obj, ecosystems, framework),
        "ci": _bool(obj, "ci", False, "template_options"),
        "dockerfile": _bool(obj, "dockerfile", False, "template_options"),
        "agents_md": _bool(obj, "agents_md", False, "template_options"),
        "precommit": _bool(obj, "precommit", False, "template_options"),
        "dependabot": _bool(obj, "dependabot", False, "template_options"),
        "postgres": _bool(obj, "postgres", False, "template_options"),
        "sqlite": _bool(obj, "sqlite", False, "template_options"),
        "frontend_framework": framework,
        "desktop_identifier": _desktop_identifier(obj, ecosystems, slug),
    }


FRONTEND_DIR = "frontend"


def _ecosystems(draft: dict[str, Any]) -> list[str]:
    """The parts of the project (contract 1): `python`, `frontend`, or both."""
    if "ecosystems" not in draft:
        if draft.get("ecosystem", "python") != "python":
            _fail("invalid_draft", "ecosystem", "only python is supported")
        return ["python"]
    items = _string_list(draft["ecosystems"], "ecosystems", len(ECOSYSTEMS) + 4)
    if not items:
        _fail("invalid_draft", "ecosystems", "needs at least one entry")
    if len(set(items)) != len(items):
        _fail("invalid_draft", "ecosystems", "contains duplicates")
    for item in items:
        if item not in ECOSYSTEMS:
            _fail("invalid_draft", "ecosystems", f"'{item}' is not supported")
    if len([item for item in items if item in BACKENDS]) > 1:
        _fail(
            "invalid_draft",
            "ecosystems",
            "a project has one backend language",
            "draft.one_backend",
        )
    if "desktop" in items and "frontend" not in items:
        _fail(
            "invalid_draft",
            "ecosystems",
            "desktop needs the frontend part",
            "draft.desktop_needs_frontend",
        )
    return [name for name in ECOSYSTEMS if name in items]


def _python_fields_unused(
    template_options: dict[str, Any], other: dict[str, Any]
) -> None:
    """Without the python part, its options must be empty (contract 2)."""
    fields = {
        "template_options.python_version": template_options["python_version"],
        "template_options.addons": [
            addon for addon in template_options["addons"] if addon in PYTHON.addons
        ],
        **other,
    }
    for field, value in fields.items():
        if value:
            _fail(
                "invalid_draft",
                field,
                "only applies to the python part",
                "draft.option_needs_python",
            )


def _packages_match(
    language: str | None, chosen: list[str], others: dict[str, list[str]]
) -> None:
    """Packages need a backend, and a catalog id belongs to its language (contract 1.11)."""
    if language is None:
        for field, value in {"catalog_packages": chosen, **others}.items():
            if value:
                _fail(
                    "invalid_draft",
                    field,
                    "needs a backend part",
                    "draft.option_needs_backend",
                )
        return
    for item in chosen:
        if not belongs(item, language):
            _fail(
                "unknown_package",
                "catalog_packages",
                f"'{item}' is not a package of the {language} part",
            )


def _frontend_packages(
    draft: Mapping[str, Any],
    ecosystems: list[str],
    template_options: Mapping[str, Any],
    catalog_ids: Collection[str] | None,
) -> tuple[list[str], list[str]]:
    """The packages of the frontend part: catalog ids that fit the framework, and npm
    names the person added in the app."""
    field = "frontend_catalog_packages"
    chosen = _catalog_packages(draft.get(field), catalog_ids, field)
    extra = _extra_packages(
        draft.get("frontend_extra_packages"),
        "node",
        "frontend_extra_packages",
        MAX_ACTIVE_EXTRA,
    )
    if "frontend" not in ecosystems:
        for name, value in ((field, chosen), ("frontend_extra_packages", extra)):
            if value:
                _fail(
                    "invalid_draft",
                    name,
                    "needs the frontend part",
                    "draft.option_needs_frontend",
                )
        return [], []
    framework = template_options["frontend_framework"]
    for item in chosen:
        if framework not in FRONTEND_PACKAGES.get(item, ()):
            _fail("unknown_package", field, f"'{item}' is not a {framework} package")
    return chosen, extra


def _addons_match(addons: list[str], ecosystems: list[str]) -> None:
    """Every add-on belongs to the backend language of the project."""
    for addon in addons:
        language = addon_backend(addon).id
        if language not in ecosystems:
            _fail(
                "invalid_draft",
                "template_options.addons",
                f"'{addon}' only applies to the {language} part",
                f"draft.option_needs_{language}",
            )


def _catalog_packages(
    value: Any,
    catalog_ids: Collection[str] | None,
    field: str = "catalog_packages",
) -> list[str]:
    ids = _string_list(value, field, MAX_CATALOG_PACKAGES)
    if len(set(ids)) != len(ids):
        _fail("invalid_draft", field, "contains duplicates")
    for item in ids:
        if not item or (catalog_ids is not None and item not in catalog_ids):
            _fail("unknown_package", field, f"'{item}' is not in the catalog")
    return ids


def _extra_packages(
    value: Any,
    language: str,
    field: str = "suggested_extra_packages",
    limit: int = MAX_EXTRA_PACKAGES,
) -> list[str]:
    items = _string_list(value, field, limit)
    seen: set[str] = set()
    for item in items:
        if not valid_extra(language, item):
            _fail("invalid_draft", field, f"'{item}' is not a plain package name")
        base = base_name(language, item)
        if field != "suggested_extra_packages" and base in seen:
            _fail("invalid_draft", field, f"'{base}' is listed twice")
        seen.add(base)
    return items


def _folders(value: Any) -> list[str]:
    items = _string_list(value, "folders", MAX_FOLDERS)
    if len(set(items)) != len(items):
        _fail("invalid_draft", "folders", "contains duplicates")
    for item in items:
        parts = item.split("/")
        if len(parts) > MAX_FOLDER_DEPTH:
            _fail(
                "invalid_draft",
                "folders",
                f"'{item}' is deeper than {MAX_FOLDER_DEPTH} levels",
            )
        if not all(_FOLDER_SEGMENT.fullmatch(part) for part in parts):
            _fail(
                "invalid_draft",
                "folders",
                f"'{item}' must be a relative path of a-z, 0-9, _ and -",
            )
        if parts[0] in FORBIDDEN_FOLDER_ROOTS:
            _fail("invalid_draft", "folders", f"'{item}' uses a reserved name")
    return items


def _license(obj: dict[str, Any]) -> str | None:
    license_id = obj.get("license")
    if license_id is not None and license_id not in LICENSES:
        _fail(
            "invalid_draft", "github.license", f"must be one of {', '.join(LICENSES)}"
        )
    return license_id


def _github(value: Any, slug: str) -> dict[str, Any]:
    obj = _object(value, "github", GITHUB_FIELDS)
    create = _bool(obj, "create", False, "github")
    if not create:
        # The short description (it feeds the README) and the license belong to the
        # project itself, so both stay without a repository.
        local: dict[str, Any] = {"create": False}
        kept = _line(obj.get("description", ""), "github.description", MAX_DESCRIPTION)
        if kept:
            local["description"] = kept
        if (license_id := _license(obj)) is not None:
            local["license"] = license_id
        return local
    repo_name = _text(obj.get("repo_name", slug), "github.repo_name", 100)
    if not _REPO_NAME.fullmatch(repo_name) or repo_name in {".", ".."}:
        _fail("invalid_draft", "github.repo_name", "not a valid repository name")
    visibility = obj.get("visibility", "private")
    if visibility not in VISIBILITIES:
        _fail("invalid_draft", "github.visibility", "must be private or public")
    license_id = _license(obj)
    if visibility == "public" and license_id is None:
        _fail(
            "license_required", "github.license", "a public repository needs a license"
        )
    description = _line(
        obj.get("description", ""), "github.description", MAX_DESCRIPTION
    )
    return {
        "create": True,
        "repo_name": repo_name,
        "visibility": visibility,
        "license": license_id,
        "description": description,
        "push": _bool(obj, "push", visibility == "private", "github"),
    }


def _apps(value: Any) -> list[str] | None:
    if value is None:
        return None
    apps = _string_list(value, "apps_to_open", len(APPS))
    if any(app not in APPS for app in apps) or len(set(apps)) != len(apps):
        _fail("invalid_draft", "apps_to_open", f"only {', '.join(APPS)}, each once")
    return apps


def _docker_push(value: Any) -> list[str]:
    """The old `true` still means ghcr.io. The result is a list in fixed order."""
    if value is None or value is False:
        return []
    if value is True:
        return ["ghcr"]
    targets = _string_list(value, "docker_push", len(DOCKER_TARGETS))
    if any(t not in DOCKER_TARGETS for t in targets) or len(set(targets)) != len(
        targets
    ):
        _fail(
            "invalid_draft",
            "docker_push",
            f"only {', '.join(DOCKER_TARGETS)}, each once",
            "draft.docker_targets_invalid",
        )
    return [target for target in DOCKER_TARGETS if target in targets]


def _hub_user(value: Any) -> str:
    name = _text(value, "docker_hub_user", MAX_ITEM_TEXT).strip().lower()
    if name and not _HUB_NAME.fullmatch(name):
        _fail(
            "invalid_draft",
            "docker_hub_user",
            "must be 4 to 30 lowercase letters and digits",
            "draft.docker_hub_user_invalid",
        )
    return name


def docker_targets(value: Any) -> list[str]:
    """Docker push targets from a message: a list, in fixed order, each once."""
    if not isinstance(value, list):
        _fail("invalid_draft", "docker_push", "must be a list")
    return _docker_push(value)


def hub_user_name(value: Any) -> str:
    """A Docker Hub name that is allowed. Empty stays empty: whether it is needed
    depends on the targets (the store checks that)."""
    return _hub_user(value)


def validate_draft(
    draft: Any,
    *,
    catalog_ids: Collection[str] | None = None,
    preset_ids: Collection[str] | None = None,
) -> dict[str, Any]:
    """Return the normalised draft with all defaults filled in, or raise `RibError`.

    `catalog_ids` and `preset_ids` come from the engine's catalog. If they are None,
    those two checks are skipped. The input is never modified.
    """
    if not isinstance(draft, dict):
        _fail("invalid_draft", "draft", "must be an object")
    _scan_secrets(draft, "draft")
    unknown = sorted(set(draft) - TOP_LEVEL_FIELDS - LEGACY_TOP_LEVEL_FIELDS)
    if unknown:
        _fail(
            "invalid_draft",
            "draft",
            f"unknown field(s): {', '.join(map(str, unknown))}",
        )

    ecosystems = _ecosystems(draft)

    preset = draft.get("based_on_preset")
    if preset is not None:
        preset = _text(preset, "based_on_preset", MAX_ITEM_TEXT)
        if preset_ids is not None and preset not in preset_ids:
            _fail("unknown_preset", "based_on_preset", f"'{preset}' not found")

    if "project_name" not in draft:
        _fail("invalid_draft", "project_name", "is required")
    project_name = _line(draft["project_name"], "project_name", MAX_PROJECT_NAME)
    names = derive_names(project_name)

    github = _github(draft.get("github"), names.repo)
    template_options = _template_options(
        draft.get("template_options"), ecosystems, names.slug
    )
    docker_push = _docker_push(draft.get("docker_push", False))
    docker_build = draft.get("docker_build", False)
    if not isinstance(docker_build, bool):
        _fail("invalid_draft", "docker_build", "must be true or false")
    docker_build = docker_build or bool(docker_push)
    docker_hub_user = _hub_user(draft.get("docker_hub_user", ""))
    catalog_packages = _with_addon_packages(
        template_options["addons"],
        _catalog_packages(draft.get("catalog_packages"), catalog_ids),
    )
    backend = backend_of(ecosystems)
    language = backend.id if backend is not None else "python"
    suggested = _extra_packages(draft.get("suggested_extra_packages"), language)
    extra = _extra_packages(
        draft.get("extra_packages"), language, "extra_packages", MAX_ACTIVE_EXTRA
    )
    frontend_catalog, frontend_extra = _frontend_packages(
        draft, ecosystems, template_options, catalog_ids
    )
    folders = _folders(draft.get("folders"))
    if "python" not in ecosystems:
        _python_fields_unused(template_options, {})
    _packages_match(
        backend.id if backend is not None else None,
        catalog_packages,
        {"suggested_extra_packages": suggested, "extra_packages": extra},
    )
    _addons_match(template_options["addons"], ecosystems)
    for database in ("postgres", "sqlite"):
        if template_options[database] and backend_of(ecosystems) is None:
            _fail(
                "invalid_draft",
                f"template_options.{database}",
                "needs a backend part",
                "draft.option_needs_backend",
            )
    if (
        backend_of(ecosystems) is not None
        and "frontend" in ecosystems
        and any(item.split("/")[0] == FRONTEND_DIR for item in folders)
    ):
        _fail("invalid_draft", "folders", f"'{FRONTEND_DIR}' is reserved")
    if (
        "desktop" in ecosystems
        and backend_of(ecosystems) is None
        and any(item.split("/")[0] == "src-tauri" for item in folders)
    ):
        _fail("invalid_draft", "folders", "'src-tauri' is reserved")
    if docker_build and not template_options["dockerfile"]:
        _fail(
            "invalid_draft",
            "docker_push" if docker_push else "docker_build",
            "needs template_options.dockerfile",
            "draft.docker_needs_dockerfile",
        )
    if "ghcr" in docker_push and not github["create"]:
        _fail(
            "invalid_draft",
            "docker_push",
            "ghcr needs github.create",
            "draft.docker_ghcr_needs_github",
        )
    if "dockerhub" in docker_push and not docker_hub_user:
        _fail(
            "invalid_draft",
            "docker_hub_user",
            "is required to push to Docker Hub",
            "draft.docker_hub_user_required",
        )

    return {
        "ecosystems": ecosystems,
        "based_on_preset": preset,
        "project_name": project_name,
        "readme_intro": _text(draft.get("readme_intro", ""), "readme_intro", MAX_TEXT),
        "template_options": template_options,
        "catalog_packages": catalog_packages,
        "suggested_extra_packages": suggested,
        "extra_packages": extra,
        "frontend_catalog_packages": frontend_catalog,
        "frontend_extra_packages": frontend_extra,
        "folders": folders,
        "github": github,
        "docker_build": docker_build,
        "docker_push": docker_push,
        "docker_hub_user": docker_hub_user,
        "apps_to_open": _apps(draft.get("apps_to_open")),
    }
