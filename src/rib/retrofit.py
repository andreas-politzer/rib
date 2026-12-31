"""Add parts, add-ons and options to a project that Rib made (docs/contract.md, 5.18
and 5.19).

The project is rendered twice from today's template: as it is (A) and with the changes
switched on (B). Only the files in which A and B differ are touched, and each one is
treated by one rule:

- a file only B has is created, if the way is free;
- a file both have, that the project still holds exactly as A makes it, is replaced;
- `.gitignore` gets the lines that B adds and the project lacks;
- `pyproject.toml` gets the new entries of `[project.scripts]` (and the packages come
  from `uv add`);
- the `package.json` of a Node backend gets what B adds, next to what the user added;
- every other file is left alone and named in `by_hand`, with the change as a patch.

Nothing is deleted. A failed run is taken back completely, lock files included.
"""

from __future__ import annotations

import copy
import difflib
import hashlib
import json
import re
import shutil
import tempfile
import tomllib
from collections.abc import Callable, Collection, Iterator, Mapping, Sequence
from contextlib import contextmanager
from dataclasses import dataclass, field
from dataclasses import replace as updated
from pathlib import Path
from typing import Any

from . import addpackages, catalog, hooks
from . import license as license_files
from .backends import (
    BACKENDS,
    GO_POSTGRES,
    GO_SQLITE,
    JVM,
    PYTHON_POSTGRES,
    addon_backend,
    backend_of,
    expand_check,
)
from .catalog import catalog_entries
from .check import _backend_item, _desktop_item, _frontend_item, _item
from .draft import (
    ADDONS,
    ECOSYSTEMS,
    FRONTEND_ADDONS,
    FRONTEND_FRAMEWORKS,
    MAX_ACTIVE_EXTRA,
    is_desktop_identifier,
)
from .errors import RibError
from .manifest import (
    MANIFEST_PATH,
    file_digest,
    project_files,
    schema_version_for,
)
from .messages import text
from .names import default_desktop_identifier, derive_names
from .packages import base_name, types_package, valid_extra
from .projects import RETROFIT_OPTIONS
from .refit import (
    _UNREADABLE,
    CHECK_TIMEOUT,
    NOT_COMPARED,
    Emit,
    _answers,
    _block_reason,
    _blocked,
    _digest,
    _drop_merged,
    _free_branch,
    _git_state,
    _in_the_way,
    _make_folders,
    _not_possible,
    _render,
    _replace_manifest,
    _write_replacing,
    planned_checks,
)
from .render import frontend_dir_of
from .runner import _ships_types
from .suggest import did_you_mean
from .system import template_revision
from .tools import Tools, program

PARTS = ("frontend", "desktop")
PATCH_LIMIT = 4000
SCRIPTS_HEADER = "[project.scripts]"
LOCK_FILES = ("uv.lock", "package-lock.json", "Cargo.lock", "go.sum")
STEPS = (
    "check_state",
    "create_branch",
    "write_files",
    "install_packages",
    "write_manifest",
    "run_checks",
)

__all__ = ["retrofit_preview", "retrofit_project"]


def _invalid(reason: str, field_name: str) -> RibError:
    return RibError(
        "invalid_request",
        text("error.invalid_request"),
        {"reason": reason, "field": field_name},
    )


def _list_of(raw: Any, name: str, allowed: Sequence[str]) -> list[str]:
    if raw is None:
        return []
    if (
        not isinstance(raw, list)
        or any(not isinstance(item, str) or item not in allowed for item in raw)
        or len(set(raw)) != len(raw)
    ):
        raise _invalid(f"{name} must be a list of {', '.join(allowed)}", name)
    return [item for item in allowed if item in raw]


def _template(manifest: Mapping[str, Any]) -> dict[str, Any]:
    value = manifest["options"].get("template_options")
    return value if isinstance(value, dict) else {}


def _ecosystems(manifest: Mapping[str, Any]) -> list[str]:
    raw = manifest["options"].get("ecosystems")
    found = [item for item in ECOSYSTEMS if isinstance(raw, list) and item in raw]
    return found or ["python"]


@dataclass
class Changes:
    options: list[str] = field(default_factory=list)
    ecosystems: list[str] = field(default_factory=list)
    addons: list[str] = field(default_factory=list)
    frontend_addons: list[str] = field(default_factory=list)
    frontend_framework: str | None = None
    desktop_identifier: str | None = None
    license: str | None = None
    # The name for the MIT copyright line, from Git; never part of the request.
    holder: str = ""
    # Java and Kotlin: own names with their version, as looked up for a run.
    pinned: list[str] | None = None
    # Single packages for parts the project has already (contract 5.19).
    catalog_packages: list[str] = field(default_factory=list)
    extra_packages: list[str] = field(default_factory=list)
    frontend_catalog_packages: list[str] = field(default_factory=list)
    frontend_extra_packages: list[str] = field(default_factory=list)

    @property
    def has_packages(self) -> bool:
        return bool(
            self.catalog_packages
            or self.extra_packages
            or self.frontend_catalog_packages
            or self.frontend_extra_packages
        )

    def shown(self) -> dict[str, Any]:
        return {
            "options": self.options,
            "ecosystems": self.ecosystems,
            "addons": self.addons,
            "frontend_addons": self.frontend_addons,
            "frontend_framework": self.frontend_framework,
            "desktop_identifier": self.desktop_identifier,
            "license": self.license,
            "catalog_packages": self.catalog_packages,
            "extra_packages": self.extra_packages,
            "frontend_catalog_packages": self.frontend_catalog_packages,
            "frontend_extra_packages": self.frontend_extra_packages,
        }


def available(manifest: Mapping[str, Any]) -> dict[str, list[str]]:
    """What this project could still get, by group."""
    template = _template(manifest)
    ecosystems = _ecosystems(manifest)
    backend = backend_of(ecosystems)
    has_frontend = "frontend" in ecosystems
    framework = template.get("frontend_framework") or "react"
    chosen_addons = template.get("addons") or []
    chosen_front = template.get("frontend_addons") or []
    return {
        "licenses": []
        if manifest["options"].get("license")
        else list(license_files.CHOICES),
        "options": [
            name
            for name in RETROFIT_OPTIONS
            if template.get(name) is not True
            and (backend is not None or name not in DATABASES)
        ],
        "ecosystems": [name for name in PARTS if name not in ecosystems],
        "addons": [
            name
            for name in (backend.addons if backend else ())
            if name not in chosen_addons
        ],
        "frontend_addons": [
            name
            for name, frameworks in FRONTEND_ADDONS.items()
            if has_frontend and framework in frameworks and name not in chosen_front
        ],
    }


def checked_changes(raw: Any, manifest: Mapping[str, Any]) -> Changes:
    """The request's `changes` as a `Changes`: known ids only, each at most once, and
    nothing the project has already. Raises `invalid_request` or `refit_blocked`."""
    if not isinstance(raw, dict):
        raise _invalid("changes must be an object", "changes")
    unknown = sorted(
        set(raw)
        - {
            "options",
            "ecosystems",
            "addons",
            "frontend_addons",
            "frontend_framework",
            "desktop_identifier",
            "license",
            *PACKAGE_FIELDS,
        }
    )
    if unknown:
        raise _invalid(f"unknown field(s): {', '.join(unknown)}", "changes")
    changes = Changes(
        options=_list_of(raw.get("options"), "options", RETROFIT_OPTIONS),
        ecosystems=_list_of(raw.get("ecosystems"), "ecosystems", ECOSYSTEMS),
        addons=_list_of(raw.get("addons"), "addons", ADDONS),
        frontend_addons=_list_of(
            raw.get("frontend_addons"), "frontend_addons", tuple(FRONTEND_ADDONS)
        ),
    )
    framework = raw.get("frontend_framework")
    if framework is not None and framework not in FRONTEND_FRAMEWORKS:
        raise _invalid("frontend_framework is not supported", "frontend_framework")
    identifier = raw.get("desktop_identifier")
    if identifier is not None and not isinstance(identifier, str):
        raise _invalid("desktop_identifier must be text", "desktop_identifier")
    changes.frontend_framework = framework
    changes.desktop_identifier = identifier or None
    chosen_license = raw.get("license")
    if chosen_license is not None and chosen_license not in license_files.CHOICES:
        raise _invalid("license is not supported", "license")
    changes.license = chosen_license
    if changes.desktop_identifier and not is_desktop_identifier(identifier):
        raise _invalid("desktop_identifier is not valid", "desktop_identifier")
    _read_packages(raw, changes, _ecosystems(manifest))
    if not (
        changes.options
        or changes.ecosystems
        or changes.addons
        or changes.frontend_addons
        or changes.has_packages
        or changes.license
    ):
        raise _invalid("nothing is chosen", "changes")

    ecosystems = _ecosystems(manifest)
    if any(name in BACKENDS for name in changes.ecosystems):
        raise _blocked("needs_move")  # the frontend would have to move into a folder
    present = [name for name in changes.ecosystems if name in ecosystems]
    if present:
        raise _blocked("already_enabled", ecosystems=present)
    after = [*ecosystems, *changes.ecosystems]
    if "desktop" in changes.ecosystems and "frontend" not in after:
        raise _blocked("desktop_needs_frontend")
    template = _template(manifest)
    if set(changes.options) & set(DATABASES) and backend_of(ecosystems) is None:
        raise _blocked("option_needs_backend")
    state = available(manifest)
    if changes.license and not state["licenses"]:
        raise _blocked("already_enabled", license=manifest["options"]["license"])
    for addon in changes.addons:
        language = addon_backend(addon).id
        if language not in ecosystems:
            raise _blocked(f"addon_needs_{language}")
    for key, chosen in (("options", changes.options), ("addons", changes.addons)):
        taken = [name for name in chosen if name not in state[key]]
        if taken:
            raise _blocked("already_enabled", **{key: taken})
    if changes.frontend_framework and "frontend" not in changes.ecosystems:
        raise _invalid(
            "frontend_framework only applies to a new frontend part",
            "frontend_framework",
        )
    if changes.desktop_identifier and "desktop" not in changes.ecosystems:
        raise _invalid(
            "desktop_identifier only applies to a new desktop part",
            "desktop_identifier",
        )
    framework_now = (
        changes.frontend_framework
        if "frontend" in changes.ecosystems
        else template.get("frontend_framework")
    ) or "react"
    if changes.frontend_addons:
        if "frontend" not in after:
            raise _blocked("addon_needs_frontend")
        have = template.get("frontend_addons") or []
        for name in changes.frontend_addons:
            if framework_now not in FRONTEND_ADDONS[name]:
                raise _invalid(
                    f"{name} does not work with {framework_now}", "frontend_addons"
                )
            if name in have:
                raise _blocked("already_enabled", frontend_addons=[name])
    return changes


PACKAGE_FIELDS = (
    "catalog_packages",
    "extra_packages",
    "frontend_catalog_packages",
    "frontend_extra_packages",
)
# The options that add a database; both need a backend and can be combined.
DATABASES = ("postgres", "sqlite")
MAX_PACKAGES = 50


def _read_packages(
    raw: Mapping[str, Any], changes: Changes, ecosystems: Sequence[str]
) -> None:
    """Checks the chosen packages and puts them into `changes`. Packages are only for
    parts the project has already, not for one the same request adds."""
    values: dict[str, list[str]] = {}
    for name in PACKAGE_FIELDS:
        value = raw.get(name)
        value = [] if value is None else value
        if (
            not isinstance(value, list)
            or len(value) > (MAX_ACTIVE_EXTRA if "extra" in name else MAX_PACKAGES)
            or any(not isinstance(item, str) or len(item) > 200 for item in value)
        ):
            raise _invalid(f"{name} must be a list of names", name)
        values[name] = value
    backend = backend_of(ecosystems)
    language = backend.id if backend is not None else None
    groups = (
        (language, "catalog_packages", "extra_packages", "option_needs_backend"),
        (
            "node" if "frontend" in ecosystems else None,
            "frontend_catalog_packages",
            "frontend_extra_packages",
            "addon_needs_frontend",
        ),
    )
    for spoken, chosen, extra, missing in groups:
        if not (values[chosen] or values[extra]):
            continue
        if spoken is None:
            raise _blocked(missing)
        frontend = chosen.startswith("frontend")
        known = {
            entry["id"]: entry
            for entry in catalog_entries(values[chosen])
            if (
                entry.get("ecosystem") == "frontend"
                if frontend
                else entry.get("ecosystem", "python") == spoken
            )
        }
        if len(known) != len(values[chosen]):
            raise _invalid("unknown or repeated package id", chosen)
        taken = {
            base_name(spoken, entry.get("package", entry["id"]))
            for entry in known.values()
        }
        for requirement in values[extra]:
            name = base_name(spoken, requirement)
            if not valid_extra(spoken, requirement) or name in taken:
                raise _invalid("not a package name, or chosen twice", extra)
            taken.add(name)
    for name in PACKAGE_FIELDS:
        setattr(changes, name, list(values[name]))


def _refuse_present(
    folder: Path, manifest: Mapping[str, Any], changes: Changes
) -> None:
    """Rib only adds: what the project declares already cannot be chosen."""
    if changes.license and license_files.has_license_file(folder):
        raise _blocked("already_enabled", license="file")
    backend = backend_of(_ecosystems(manifest))
    found: list[str] = []
    if backend is not None:
        wanted = addpackages.names_of(backend.id, changes.catalog_packages)
        wanted += [base_name(backend.id, r) for r in changes.extra_packages]
        if wanted:
            have = addpackages.declared(backend.id, folder)
            found += [name for name in wanted if name in have]
    wanted = addpackages.names_of("node", changes.frontend_catalog_packages)
    wanted += [base_name("node", r) for r in changes.frontend_extra_packages]
    if wanted:
        sub = str(_answers(manifest)[0].get("frontend_dir") or "")
        have = addpackages.declared("node", folder / sub)
        found += [name for name in wanted if name in have]
    if found:
        raise _blocked("already_enabled", packages=found)


def changed_manifest(manifest: Mapping[str, Any], changes: Changes) -> dict[str, Any]:
    """A copy of the manifest as it will be after the changes. The files list is left
    as it is."""
    data = copy.deepcopy(dict(manifest))
    options = data["options"]
    options["ecosystems"] = [*_ecosystems(manifest), *changes.ecosystems]
    data["schema_version"] = max(
        int(data.get("schema_version") or 1),
        schema_version_for(options["ecosystems"]),
    )
    template = options.setdefault("template_options", {})
    for name in changes.options:
        template[name] = True
    if changes.license:
        options["license"] = changes.license
    if changes.addons:
        template["addons"] = [*(template.get("addons") or []), *changes.addons]
    if changes.frontend_addons:
        template["frontend_addons"] = [
            *(template.get("frontend_addons") or []),
            *changes.frontend_addons,
        ]
    if "frontend" in changes.ecosystems:
        template["frontend_framework"] = changes.frontend_framework or "react"
    if "desktop" in changes.ecosystems:
        slug = derive_names(str(options.get("project_name") or "")).slug
        template["desktop_identifier"] = changes.desktop_identifier or (
            default_desktop_identifier(slug)
        )
    added = {name: list(getattr(changes, name)) for name in PACKAGE_FIELDS}
    added["catalog_packages"] += _new_packages(changes)
    for key, packages in added.items():
        if packages:
            listed = options.get(key)
            listed = listed if isinstance(listed, list) else []
            options[key] = list(dict.fromkeys([*listed, *packages]))
    _keep_readable(options, changes)
    return data


def _keep_readable(options: dict[str, Any], changes: Changes) -> None:
    """The own packages in the manifest must stay a valid draft, or the project could
    not be compared any more: each name once, the newest ones, at most as many as a
    new project allows. The project's own files keep every package."""
    backend = backend_of(options["ecosystems"])
    for extra, chosen, language in (
        ("extra_packages", "catalog_packages", backend.id if backend else None),
        ("frontend_extra_packages", "frontend_catalog_packages", "node"),
    ):
        added = getattr(changes, extra)
        picked = getattr(changes, chosen)
        if language is None or not (added or picked):
            continue
        listed = options.get(extra)
        if not isinstance(listed, list):
            continue
        replaced = {base_name(language, item) for item in added}
        replaced |= set(addpackages.names_of(language, picked))
        kept = [
            item
            for item in listed
            if item in added or base_name(language, item) not in replaced
        ]
        options[extra] = kept[-MAX_ACTIVE_EXTRA:]


def _has_frontend_packages(manifest: Mapping[str, Any]) -> bool:
    """Did Rib add packages to the frontend's `package.json`? Then it differs from the
    template without the user having touched it, and new entries are merged in."""
    options = manifest.get("options") or {}
    return bool(
        options.get("frontend_catalog_packages")
        or options.get("frontend_extra_packages")
    )


def _chosen_crates(manifest: Mapping[str, Any]) -> set[str]:
    """The crates Rib added from the catalog when it created the project."""
    ids = (manifest.get("options") or {}).get("catalog_packages") or []
    return {
        item.removeprefix("crate:")
        for item in ids
        if isinstance(item, str) and item.startswith("crate:")
    }


def _cargo_additions(
    project_text: str, old: str, new: str, chosen: Collection[str] = ()
) -> list[list[str]] | None:
    """The `cargo add` arguments for the dependencies the template adds between `old`
    and `new`, for a `Cargo.toml` the user changed. None where that cannot be done
    safely: another part of the file differs, or a dependency is set differently. A
    crate in `chosen` was put there by Rib: it only gets the features it lacks."""
    try:
        have, before, after = (tomllib.loads(part) for part in (project_text, old, new))
    except tomllib.TOMLDecodeError:
        return None
    tables = ("dependencies", "dev-dependencies")

    def rest(data: dict[str, Any]) -> dict[str, Any]:
        return {k: v for k, v in data.items() if k not in tables}

    if rest(before) != rest(after):
        return None
    commands: list[list[str]] = []
    for table in tables:
        was, now = before.get(table) or {}, after.get(table) or {}
        mine = have.get(table) or {}
        if any(name not in now or now[name] != value for name, value in was.items()):
            return None
        for name, spec in now.items():
            if name in was or mine.get(name) == spec:
                continue
            if name in mine and name not in chosen:
                return None
            if name in mine:
                have_spec = mine[name] if isinstance(mine[name], dict) else {}
                wanted = [] if isinstance(spec, str) else spec.get("features", [])
                missing = [f for f in wanted if f not in have_spec.get("features", [])]
                if missing:
                    dev = ["--dev"] if table == "dev-dependencies" else []
                    commands.append([*dev, name, "--features", ",".join(missing)])
                continue
            version = spec if isinstance(spec, str) else spec["version"]
            argv = ["--dev"] if table == "dev-dependencies" else []
            argv.append(f"{name}@{version}")
            features = [] if isinstance(spec, str) else spec.get("features", [])
            if features:
                argv += ["--features", ",".join(features)]
            commands.append(argv)
    return commands


def _new_packages(changes: Changes) -> list[str]:
    """The catalog packages that the new Python add-ons bring."""
    found: list[str] = []
    for addon in catalog.addons():
        if addon.get("id") in changes.addons:
            found += [
                item for item in addon.get("auto_packages", []) if item not in found
            ]
    return found


def _patch(path: str, before: bytes | None, after: bytes) -> dict[str, Any]:
    old = (before or b"").decode("utf-8", "replace").splitlines(keepends=True)
    new = after.decode("utf-8", "replace").splitlines(keepends=True)
    lines = difflib.unified_diff(old, new, f"a/{path}", f"b/{path}", n=2)
    body = "".join(lines)
    return {"patch": body[:PATCH_LIMIT], "truncated": len(body) > PATCH_LIMIT}


def _section(data: str) -> tuple[list[str], list[str]]:
    """The lines of `[project.scripts]` and all other lines of a `pyproject.toml`."""
    inside = False
    scripts: list[str] = []
    rest: list[str] = []
    for line in data.splitlines():
        stripped = line.strip()
        if stripped.startswith("["):
            inside = stripped == SCRIPTS_HEADER
            if inside:
                rest.append(line)
                continue
        (scripts if inside and stripped else rest).append(line)
    return scripts, [line for line in rest if line.strip()]


def _script_key(line: str) -> str:
    return line.split("=", 1)[0].strip()


def _with_scripts(project_text: str, lines: Sequence[str]) -> str | None:
    """The text of a `pyproject.toml` with `lines` added to `[project.scripts]`. None
    where the file is not in the shape the template makes (the header is not there
    exactly once). Lines that are already there are not added again."""
    rows = project_text.splitlines(keepends=True)
    heads = [i for i, row in enumerate(rows) if row.strip() == SCRIPTS_HEADER]
    if len(heads) != 1:
        return None
    end = heads[0] + 1
    keys: set[str] = set()
    while end < len(rows) and not rows[end].lstrip().startswith("["):
        if rows[end].strip():
            keys.add(_script_key(rows[end]))
        end += 1
    last = end
    while last > heads[0] + 1 and not rows[last - 1].strip():
        last -= 1
    newline = "\r\n" if "\r\n" in project_text else "\n"
    fresh = [line + newline for line in lines if _script_key(line) not in keys]
    if last > 0 and fresh and not rows[last - 1].endswith(("\n", "\r\n")):
        rows[last - 1] += newline
    return "".join([*rows[:last], *fresh, *rows[last:]])


PACKAGE_SECTIONS = ("engines", "scripts", "dependencies", "devDependencies")


def _with_package_entries(project_text: str, old: str, new: str) -> str | None:
    """The text of a `package.json` with what the template adds or changes between
    `old` and `new`. None where that cannot be done safely: a file that is not a JSON
    object, a change outside the four sections, or an entry the user set differently."""
    try:
        have, before, after = (json.loads(part) for part in (project_text, old, new))
    except ValueError:
        return None
    if not all(isinstance(data, dict) for data in (have, before, after)):
        return None

    def rest(data: dict[str, Any]) -> dict[str, Any]:
        return {k: v for k, v in data.items() if k not in PACKAGE_SECTIONS}

    if rest(before) != rest(after):
        return None
    changed = False
    for section in PACKAGE_SECTIONS:
        was, will = before.get(section, {}), after.get(section, {})
        mine = have.get(section, {})
        if not all(isinstance(part, dict) for part in (was, will, mine)):
            return None
        if set(was) - set(will):
            return None
        for key, value in will.items():
            if was.get(key) == value or mine.get(key) == value:
                continue
            if mine.get(key) != was.get(key):
                return None
            mine[key] = value
            have[section] = mine
            changed = True
        if changed and section.lower().endswith("dependencies") and section in have:
            have[section] = dict(sorted(have[section].items()))
    if not changed:
        return project_text
    body = json.dumps(have, indent=2, ensure_ascii=False) + "\n"
    return body.replace("\n", "\r\n") if "\r\n" in project_text else body


def _with_lines(project_text: str, lines: Sequence[str]) -> str | None:
    """The text of an ignore file with the lines that are not there yet appended."""
    have = {line.strip() for line in project_text.splitlines()}
    fresh = [line for line in lines if line.strip() and line.strip() not in have]
    if not fresh:
        return None
    newline = "\r\n" if "\r\n" in project_text else "\n"
    body = project_text
    if body and not body.endswith("\n"):
        body += newline
    return body + "".join(line + newline for line in fresh)


_GRADLE_DEPENDENCY = re.compile(
    r"^\s*(implementation|testImplementation|runtimeOnly)\("
)
_GRADLE_TASK = re.compile(r"\ntasks\.register<JavaExec>\(.*?\n\}\n", re.DOTALL)


def _with_gradle(project_text: str, old: str, new: str) -> str | None:
    """The text of a `build.gradle.kts` the user changed, with the libraries and the
    start task the template adds between `old` and `new`. None where that cannot be
    done safely: the template changes anything else, or there is no plain
    `dependencies {` block."""
    old_lines = old.splitlines()
    tasks = [t for t in _GRADLE_TASK.findall(new) if t not in old]
    rest = new
    for task in tasks:
        rest = rest.replace(task, "")
    added = [
        line
        for line in rest.splitlines()
        if _GRADLE_DEPENDENCY.match(line) and line not in old_lines
    ]
    kept = [line for line in rest.splitlines() if line not in added]
    if [x for x in kept if x.strip()] != [x for x in old_lines if x.strip()]:
        return None
    newline = "\r\n" if "\r\n" in project_text else "\n"
    lines = project_text.replace("\r\n", "\n").split("\n")
    have = {line.strip() for line in lines}
    added = [line for line in added if line.strip() not in have]
    if added:
        try:
            start = lines.index("dependencies {")
            end = lines.index("}", start)
        except ValueError:
            return None
        lines[end:end] = added
    text = "\n".join(lines)
    for task in tasks:
        if task.strip().splitlines()[0] not in text:
            text = text.rstrip("\n") + "\n" + task
    return text.replace("\n", newline)


@dataclass
class Plan:
    source: Path  # the project with the changes (B)
    digests: dict[str, str]  # of every file there
    old: dict[str, str]  # digests of every file as the project is rendered now (A)
    answers: dict[str, Any]  # the Copier answers of B
    manifest: dict[str, Any]  # the manifest as it will be
    add: list[str] = field(default_factory=list)
    replace: list[str] = field(default_factory=list)
    merge: dict[str, str] = field(default_factory=dict)  # path -> new text
    scripts: list[str] = field(default_factory=list)
    by_hand: list[dict[str, Any]] = field(default_factory=list)
    skip: list[dict[str, str]] = field(default_factory=list)
    packages: list[str] = field(default_factory=list)
    npm_folders: list[str] = field(default_factory=list)
    cargo: list[list[str]] = field(default_factory=list)
    go: list[str] = field(default_factory=list)
    npm_add: list[dict[str, Any]] = field(default_factory=list)
    gradle: list[str] = field(default_factory=list)  # lines added to the build file
    folder_of_frontend: str = ""

    @property
    def empty(self) -> bool:
        return not (
            self.add
            or self.replace
            or self.merge
            or self.packages
            or self.cargo
            or self.go
            or self.npm_add
        )


def _npm_addition(
    folder: str, ids: Sequence[str], extras: Sequence[str]
) -> dict[str, Any] | None:
    if not (ids or extras):
        return None
    entries = catalog_entries(ids)
    return {
        "folder": folder,
        "runtime": [e["package"] for e in entries if e["kind"] == "runtime"]
        + list(extras),
        "dev": [e["package"] for e in entries if e["kind"] == "dev"],
        "extras": list(extras),
    }


def _plan_packages(
    plan: Plan, root: Path, language: str | None, changes: Changes
) -> None:
    """Adds the single packages (contract 5.19) to the plan."""
    ids, extras = changes.catalog_packages, changes.extra_packages
    frontend = _npm_addition(
        plan.folder_of_frontend,
        changes.frontend_catalog_packages,
        changes.frontend_extra_packages,
    )
    if language == "node":
        backend = _npm_addition("", ids, extras)
        plan.npm_add += [backend] if backend else []
    elif language == "python":
        plan.packages = list(dict.fromkeys([*plan.packages, *ids, *extras]))
    elif language == "rust":
        for entry in catalog_entries(ids):
            argv = ["--dev"] if entry["kind"] == "dev" else []
            argv.append(entry["package"])
            if entry.get("features"):
                argv += ["--features", ",".join(entry["features"])]
            plan.cargo.append(argv)
        plan.cargo += [[requirement] for requirement in extras]
    elif language == "go":
        chosen = [e["package"] for e in catalog_entries(ids)]
        plan.go = list(dict.fromkeys([*plan.go, *chosen, *extras]))
    elif language in JVM and (ids or extras):
        _plan_gradle(plan, root, changes)
    plan.npm_add += [frontend] if frontend else []


def _plan_gradle(plan: Plan, root: Path, changes: Changes) -> None:
    name = addpackages.GRADLE_FILE
    pinned = changes.extra_packages if changes.pinned is None else changes.pinned
    lines = addpackages.gradle_lines(changes.catalog_packages, pinned)
    if name in plan.replace:
        text_now = _read_text(plan.source / name)
    else:
        text_now = plan.merge.get(name) or _read_text(root / name)
    merged = (
        addpackages.with_gradle_lines(text_now, lines) if text_now is not None else None
    )
    if merged is None:
        body = "\n".join(lines) + "\n"
        plan.by_hand.append(
            {"path": name, "reason": "packages", "patch": body, "truncated": False}
        )
        options = plan.manifest["options"]
        for key, chosen in (
            ("catalog_packages", changes.catalog_packages),
            ("extra_packages", changes.extra_packages),
        ):
            if chosen:
                options[key] = [x for x in options[key] if x not in chosen]
        return
    if name in plan.replace:
        plan.replace.remove(name)
    plan.merge[name] = merged
    plan.gradle = [line.split('"')[1] for line in lines]


def _plan_license(
    plan: Plan, root: Path, template_dir: Path, changes: Changes, python: bool
) -> None:
    text_of_license = license_files.license_text(
        template_dir, changes.license, changes.holder
    )
    (plan.source / "LICENSE").write_bytes(text_of_license.encode("utf-8"))
    plan.digests["LICENSE"] = file_digest(plan.source / "LICENSE")
    if "LICENSE" not in plan.add:
        plan.add.append("LICENSE")
    name = "pyproject.toml"
    if not python or name in plan.replace:
        return
    have = plan.merge.get(name) or _read_text(root / name)
    merged = (
        license_files.with_license_line(have, changes.license)
        if have is not None
        else None
    )
    if merged is not None:
        plan.merge[name] = merged


def _read_text(path: Path) -> str | None:
    try:
        if path.is_symlink() or not path.is_file():
            return None
        return path.read_bytes().decode("utf-8")
    except (OSError, UnicodeDecodeError):
        return None


@contextmanager
def plan_retrofit(
    template_dir: Path,
    folder: Path,
    manifest: Mapping[str, Any],
    changes: Changes,
) -> Iterator[Plan]:
    if template_revision(template_dir) == "none":
        raise _not_possible("template_missing")
    target = changed_manifest(manifest, changes)
    old_answers, old_folders = _answers(manifest)
    new_answers, new_folders = _answers(target)
    root = folder.resolve()
    with tempfile.TemporaryDirectory(prefix="rib-retrofit-") as scratch:
        old_dir = Path(scratch) / "old"
        new_dir = Path(scratch) / "new"
        _render(template_dir, old_dir, old_answers, old_folders)
        _render(template_dir, new_dir, new_answers, new_folders)
        before = project_files(old_dir)
        after = project_files(new_dir)
        plan = Plan(
            new_dir,
            after,
            before,
            new_answers,
            target,
            folder_of_frontend=str(new_answers.get("frontend_dir") or ""),
        )
        parts_added = bool(changes.ecosystems)
        frontend_package = f"{plan.folder_of_frontend}/package.json".lstrip("/")
        for relative in sorted(after):
            if relative in before and before[relative] == after[relative]:
                continue
            fresh = (new_dir / relative).read_bytes()
            if relative not in before:
                reason = _in_the_way(root, relative)
                if reason is None:
                    plan.add.append(relative)
                elif _digest(root, relative) != after[relative]:
                    plan.skip.append({"path": relative, "reason": reason})
                continue
            old_bytes = (old_dir / relative).read_bytes()
            if relative == ".gitignore":
                old_lines = old_bytes.decode("utf-8", "replace").splitlines()
                added = [
                    row
                    for row in fresh.decode("utf-8", "replace").splitlines()
                    if row not in old_lines
                ]
                current = _read_text(root / relative)
                if current is None:
                    plan.by_hand.append(
                        {"path": relative, "reason": "unreadable"}
                        | _patch(relative, old_bytes, fresh)
                    )
                else:
                    merged = _with_lines(current, added)
                    if merged is not None:
                        plan.merge[relative] = merged
                continue
            if relative == "pyproject.toml":
                old_scripts, old_rest = _section(old_bytes.decode("utf-8", "replace"))
                new_scripts, new_rest = _section(fresh.decode("utf-8", "replace"))
                lines = [line for line in new_scripts if line not in old_scripts]
                have = _read_text(root / relative)
                merged = (
                    _with_scripts(have, lines)
                    if have is not None and old_rest == new_rest
                    else None
                )
                if merged is None:
                    plan.by_hand.append(
                        {"path": relative, "reason": "scripts"}
                        | _patch(relative, old_bytes, fresh)
                    )
                else:
                    plan.scripts = lines
                    plan.merge[relative] = merged
                continue
            if (
                (relative == "package.json" and new_answers.get("node"))
                or (relative == frontend_package and _has_frontend_packages(manifest))
            ) and _digest(root, relative) != before[relative]:
                have = _read_text(root / relative)
                merged = (
                    _with_package_entries(
                        have,
                        old_bytes.decode("utf-8", "replace"),
                        fresh.decode("utf-8", "replace"),
                    )
                    if have is not None
                    else None
                )
                if merged is None:
                    plan.by_hand.append(
                        {"path": relative, "reason": "differs"}
                        | _patch(relative, old_bytes, fresh)
                    )
                elif merged != have:
                    plan.merge[relative] = merged
                continue
            if (
                relative == "build.gradle.kts"
                and any(new_answers.get(name) for name in JVM)
                and _digest(root, relative) != before[relative]
            ):
                have = _read_text(root / relative)
                merged = (
                    _with_gradle(
                        have,
                        old_bytes.decode("utf-8", "replace"),
                        fresh.decode("utf-8", "replace"),
                    )
                    if have is not None
                    else None
                )
                if merged is None:
                    plan.by_hand.append(
                        {"path": relative, "reason": "differs"}
                        | _patch(relative, old_bytes, fresh)
                    )
                elif merged != have:
                    plan.merge[relative] = merged
                continue
            if (
                relative == "Cargo.toml"
                and new_answers.get("rust")
                and _digest(root, relative) != before[relative]
            ):
                have = _read_text(root / relative)
                additions = (
                    _cargo_additions(
                        have,
                        old_bytes.decode("utf-8", "replace"),
                        fresh.decode("utf-8", "replace"),
                        _chosen_crates(manifest),
                    )
                    if have is not None
                    else None
                )
                if additions is None:
                    plan.by_hand.append(
                        {"path": relative, "reason": "differs"}
                        | _patch(relative, old_bytes, fresh)
                    )
                else:
                    plan.cargo = additions
                continue
            if relative in NOT_COMPARED:
                plan.by_hand.append(
                    {"path": relative, "reason": "never_taken"}
                    | _patch(relative, old_bytes, fresh)
                )
                continue
            mine = _digest(root, relative)
            if mine is not _UNREADABLE and mine == before[relative]:
                plan.replace.append(relative)
            else:
                plan.by_hand.append(
                    {"path": relative, "reason": "differs"}
                    | _patch(relative, old_bytes, fresh)
                )
        if parts_added and plan.skip:
            raise _blocked("in_the_way", paths=[item["path"] for item in plan.skip])
        postgres = "postgres" in changes.options
        python = bool(new_answers.get("python"))
        if new_answers.get("go"):
            plan.go = [
                driver
                for name, driver in (("postgres", GO_POSTGRES), ("sqlite", GO_SQLITE))
                if name in changes.options
            ]
        plan.packages = [
            *_new_packages(changes),
            *([PYTHON_POSTGRES] if postgres and python else []),
            *(["pre-commit"] if "precommit" in changes.options and python else []),
        ]
        backend = backend_of(_ecosystems(manifest))
        _plan_packages(plan, root, backend.id if backend else None, changes)
        if changes.license:
            _plan_license(
                plan, root, template_dir, changes, bool(new_answers.get("python"))
            )
        written = {*plan.add, *plan.replace, *plan.merge}
        folders = [plan.folder_of_frontend]
        if new_answers.get("node"):
            folders = ["", *folders]
        plan.npm_folders = [
            folder
            for folder in dict.fromkeys(folders)
            if f"{folder}/package.json".lstrip("/") in written
        ]
        yield plan


Choice = tuple[str, str]  # (kind, id): kind is part, addon, frontend_addon or option


def _choices(changes: Changes) -> list[Choice]:
    return [
        *(("part", name) for name in changes.ecosystems),
        *(("addon", name) for name in changes.addons),
        *(("frontend_addon", name) for name in changes.frontend_addons),
        *(("option", name) for name in changes.options),
    ]


def _without(changes: Changes, choice: Choice) -> Changes:
    """The changes without one choice, and without what only works with it: leaving out
    a new frontend part also leaves out a new desktop part and the frontend add-ons."""
    kind, name = choice
    gone_frontend = (kind, name) == ("part", "frontend")
    reduced = updated(
        changes,
        options=[x for x in changes.options if (kind, name) != ("option", x)],
        ecosystems=[
            x
            for x in changes.ecosystems
            if (kind, name) != ("part", x) and not (gone_frontend and x == "desktop")
        ],
        addons=[x for x in changes.addons if (kind, name) != ("addon", x)],
        frontend_addons=[
            x
            for x in changes.frontend_addons
            if (kind, name) != ("frontend_addon", x) and not gone_frontend
        ],
        frontend_framework=None if gone_frontend else changes.frontend_framework,
        desktop_identifier=(
            None
            if gone_frontend or (kind, name) == ("part", "desktop")
            else changes.desktop_identifier
        ),
    )
    return reduced


def _footprint(plan: Plan) -> dict[str, tuple[str, str]]:
    """Every path the plan touches: how, and a fingerprint of what ends up there."""
    found: dict[str, tuple[str, str]] = {}

    def stamp(value: str) -> str:
        return hashlib.sha256(value.encode("utf-8", "replace")).hexdigest()

    for path in plan.add:
        found[path] = ("add", plan.digests.get(path, ""))
    for path in plan.replace:
        found[path] = ("replace", plan.digests.get(path, ""))
    for path, merged in plan.merge.items():
        found[path] = ("merge", stamp(merged))
    for item in plan.by_hand:
        found[item["path"]] = ("by_hand", plan.digests.get(item["path"], ""))
    for item in plan.skip:
        found[item["path"]] = ("skip", plan.digests.get(item["path"], ""))
    return found


def _listing(plan: Plan, paths: set[str]) -> dict[str, Any]:
    return {
        "would_add": [p for p in plan.add if p in paths],
        "would_replace": [p for p in plan.replace if p in paths],
        "would_merge": sorted(p for p in plan.merge if p in paths),
        "by_hand": [i for i in plan.by_hand if i["path"] in paths],
        "skipped": [i for i in plan.skip if i["path"] in paths],
    }


def _differences(
    everything: Mapping[str, tuple[str, str]],
    other: Mapping[str, tuple[str, str]] | None,
) -> tuple[set[str], set[str]]:
    """Against a plan without one choice: the paths that only exist (or are handled in
    another way) with it, and the paths that exist anyway but end up different."""
    if other is None:
        return set(), set()
    brought = {
        path
        for path, (how, _) in everything.items()
        if path not in other or other[path][0] != how
    }
    differing = {
        path for path, mark in everything.items() if other.get(path) != mark
    } - brought
    return brought, differing


def split_by_choice(
    template_dir: Path,
    folder: Path,
    manifest: Mapping[str, Any],
    changes: Changes,
    plan: Plan,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Which of the plan's files come from which choice. A file that two choices need
    is listed under both. What no choice explains stays in the second answer."""
    everything = _footprint(plan)
    choices = _choices(changes)
    if len(choices) == 1 and not changes.license:
        kind, name = choices[0]
        return [
            {"kind": kind, "id": name, **_listing(plan, set(everything))}
        ], _listing(plan, set())
    owned: dict[Choice, set[str]] = {}
    changed: dict[Choice, set[str]] = {}
    without: dict[Choice, dict[str, tuple[str, str]] | None] = {}
    for choice in choices:
        try:
            with plan_retrofit(
                template_dir, folder, manifest, _without(changes, choice)
            ) as reduced:
                without[choice] = _footprint(reduced)
        except RibError:
            without[choice] = None
        owned[choice], changed[choice] = _differences(everything, without[choice])
    frontend = ("part", "frontend")
    dependents = [
        choice
        for choice in choices
        if choice[0] == "frontend_addon" or choice == ("part", "desktop")
    ]
    if frontend in owned and dependents and without[frontend] is not None:
        # The new frontend on its own: what it needs without the desktop part and
        # the frontend add-ons that come along with it.
        alone = changes
        for dependent in dependents:
            alone = _without(alone, dependent)
        alone.frontend_framework = changes.frontend_framework
        try:
            with plan_retrofit(template_dir, folder, manifest, alone) as only:
                owned[frontend], changed[frontend] = _differences(
                    _footprint(only), without[frontend]
                )
        except RibError:
            pass
    # A file belongs to the choices that bring it into being. One that exists anyway
    # and only reads differently belongs to the choices that change it.
    brought = set().union(*owned.values())
    for choice in choices:
        owned[choice] = owned[choice] | (changed[choice] - brought)
    split = [
        {"kind": kind, "id": name, **_listing(plan, owned[(kind, name)])}
        for kind, name in choices
    ]
    explained = set().union(*owned.values()) if owned else set()
    return split, _listing(plan, set(everything) - explained)


def tool_items(
    manifest: Mapping[str, Any], changes: Changes, env: Any
) -> list[dict[str, Any]]:
    """The tools this change needs, checked like the review page does it. Entries with
    status `error` block the run."""
    items: list[dict[str, Any]] = []
    template = _template(manifest)
    for language in ("node", "rust", "go", *JVM):
        if language in _ecosystems(manifest) and (
            changes.addons
            or set(changes.options) & set(DATABASES)
            or changes.catalog_packages
            or changes.extra_packages
        ):
            sqlite = "sqlite" in changes.options or bool(template.get("sqlite"))
            items.append(_backend_item(language, env, sqlite))
    if (
        "frontend" in changes.ecosystems
        or changes.frontend_addons
        or changes.frontend_catalog_packages
        or changes.frontend_extra_packages
    ):
        framework = (
            changes.frontend_framework
            if "frontend" in changes.ecosystems
            else template.get("frontend_framework")
        ) or "react"
        wanted = [*(template.get("frontend_addons") or []), *changes.frontend_addons]
        items.append(
            _frontend_item(
                {
                    "template_options": {
                        "frontend_framework": framework,
                        "frontend_addons": wanted,
                    }
                },
                env,
            )
        )
    if "desktop" in changes.ecosystems:
        items.append(_desktop_item(env))
    if changes.license == "MIT" and not changes.holder:
        items.append(_item("license", "warning", "license.no_holder"))
    return items


def _unknown_packages(
    manifest: Mapping[str, Any], changes: Changes, env: Any
) -> dict[str, Any] | None:
    """The first own package name that its registry does not know, with close names.
    Without a network or the program nothing is reported."""
    backend = backend_of(_ecosystems(manifest))
    for language, extras in (
        (backend.id if backend else None, changes.extra_packages),
        ("node", changes.frontend_extra_packages),
    ):
        if language is None or not extras:
            continue
        unknown = None
        if language == "python":
            reason = env.unresolvable_requirements(
                list(extras),
                _template(manifest).get("python_version") or catalog.DEFAULT_PYTHON,
            )
            if reason:
                found = re.match(r"(\S+) was not found in the package registry", reason)
                unknown = found.group(1) if found else extras[0]
        else:
            unknown = env.missing_package(language, list(extras))
        if unknown:
            name = base_name(language, unknown)
            return {
                "packages": [name],
                "suggestions": did_you_mean(name, language=language),
            }
    return None


def _framework_warning(
    manifest: Mapping[str, Any], changes: Changes, env: Any
) -> list[dict[str, Any]]:
    """An own frontend package made for another framework: a warning, no block."""
    framework = _template(manifest).get("frontend_framework") or "react"
    other = []
    for requirement in changes.frontend_extra_packages:
        needs = env.peer_frameworks(requirement)
        if needs and framework not in needs:
            names = "/".join(name.capitalize() for name in needs)
            other.append(f"{base_name('node', requirement)} ({names})")
    if not other:
        return []
    return [
        _item(
            "frontend_packages",
            "warning",
            "packages.wrong_framework",
            packages=", ".join(other),
            framework=framework.capitalize(),
        )
    ]


def _run_checks_for(
    answers: Mapping[str, Any], frontend_dir: str, scratch_target: Path | None
) -> list[tuple[str, list[str], str]]:
    checks = planned_checks(answers)
    if answers.get("desktop"):
        argv = [program("cargo"), "check"]
        if scratch_target is not None:
            argv += ["--target-dir", str(scratch_target)]
        checks.append(("cargo", argv, f"{frontend_dir}/src-tauri".lstrip("/")))
    return checks


def _present(folder: Path, manifest: Mapping[str, Any]) -> dict[str, list[str]]:
    """The catalog packages the project has already, so the app can mark them."""
    ecosystems = _ecosystems(manifest)
    backend = backend_of(ecosystems)
    frontend: list[str] = []
    if "frontend" in ecosystems:
        sub = frontend_dir_of(ecosystems)
        have = addpackages.declared("node", folder / sub)
        frontend = sorted(
            entry["id"]
            for entry in catalog.catalog_of("frontend")
            if base_name("node", entry.get("package", entry["id"])) in have
        )
    return {
        "backend": addpackages.present_ids(backend.id, folder) if backend else [],
        "frontend": frontend,
    }


def _set_holder(tools: Tools, folder: Path, changes: Changes) -> None:
    if changes.license == "MIT":
        found = tools.capture(["git", "config", "user.name"], cwd=folder)
        changes.holder = found.stdout.strip() if found.ok else ""


def _available_in(folder: Path, manifest: Mapping[str, Any]) -> dict[str, list[str]]:
    found = available(manifest)
    if license_files.has_license_file(folder):
        found["licenses"] = []
    return found


def retrofit_preview(
    tools: Tools,
    template_dir: Path,
    folder: Path,
    manifest: Mapping[str, Any],
    raw_changes: Any,
    env: Any,
) -> dict[str, Any]:
    """The answer to `project_retrofit_preview`. Nothing is written."""
    git = _git_state(tools, folder)
    template = _template(manifest)
    result: dict[str, Any] = {
        "available": _available_in(folder, manifest),
        "defaults": {
            "frontend_framework": "react",
            "desktop_identifier": default_desktop_identifier(
                derive_names(str(manifest["options"].get("project_name") or "")).slug
            ),
            "existing_frontend_framework": template.get("frontend_framework"),
        },
        "changes": None,
        "present_packages": _present(folder, manifest),
        "would_add": [],
        "would_replace": [],
        "would_merge": [],
        "by_choice": [],
        "shared": {
            "would_add": [],
            "would_replace": [],
            "would_merge": [],
            "by_hand": [],
            "skipped": [],
        },
        "scripts": [],
        "by_hand": [],
        "skipped": [],
        "installs": [],
        "tools": [],
        "git": git,
        "blocked": None,
        "branch": None,
        "checks": [],
    }
    if raw_changes is None:
        result["blocked"] = _block_reason(git, False)
        return result
    changes = checked_changes(raw_changes, manifest)
    _set_holder(tools, folder, changes)
    result["changes"] = changes.shown()
    reason: str | None = _block_reason(git, False)
    try:
        _refuse_present(folder.resolve(), manifest, changes)
        with plan_retrofit(template_dir, folder, manifest, changes) as plan:
            result["would_add"] = list(plan.add)
            result["would_replace"] = list(plan.replace)
            result["would_merge"] = sorted(plan.merge)
            result["scripts"] = list(plan.scripts)
            result["by_hand"] = list(plan.by_hand)
            result["skipped"] = list(plan.skip)
            result["by_choice"], result["shared"] = split_by_choice(
                template_dir, folder, manifest, changes, plan
            )
            result["installs"] = _installs(plan)
            result["checks"] = [
                name
                for name, _, _ in _run_checks_for(
                    plan.answers, plan.folder_of_frontend, None
                )
            ]
            nothing = plan.empty
    except RibError as error:
        if error.code != "refit_blocked":
            raise
        result["blocked"] = reason or str(error.details.get("reason"))
        result["blocked_details"] = {
            key: value for key, value in error.details.items() if key != "reason"
        }
        return result
    items = tool_items(manifest, changes, env)
    if reason is None:
        unknown = _unknown_packages(manifest, changes, env)
        if unknown:
            result["blocked"] = "package_not_found"
            result["blocked_details"] = unknown
            result["tools"] = items
            return result
        items = [*items, *_framework_warning(manifest, changes, env)]
    result["tools"] = items
    if reason is None and any(item["status"] == "error" for item in items):
        reason = "tools_missing"
    if reason is None and nothing:
        reason = "nothing_to_change"
    if reason is None:
        result["branch"] = _free_branch(tools, folder)
        if result["branch"] is None:
            reason = "branch_taken"
    result["blocked"] = reason
    return result


HOOK_NAMES = ("pre-commit", "pre-push")
# Packages that are not in the catalog but belong to an option; always development ones.
DEV_ONLY = frozenset({"pre-commit"})


def _install_hooks(
    tools: Tools, root: Path, undo: _Undo, on_line: Callable[[str, str], None]
) -> str:
    """Turns the hooks on: `pre-commit install` with Python, else `core.hooksPath`,
    unless the repository runs other hooks already. A failure is no reason to take the run
    back: the files and the package are fine, the user can run the command. Returns
    `installed` or `failed`. Hook files that did not exist before are remembered, so a
    later failure takes them back as well."""
    if hooks.present(root):
        if hooks.other_hooks(tools, root):
            on_line(
                "stdout", "Other Git hooks are set up here, they are left as they are"
            )
            return "failed"
        on_line("stdout", "$ " + hooks.ENABLE_COMMAND)
        if not tools.run(list(hooks.ENABLE), cwd=root, on_line=on_line, timeout=60).ok:
            return "failed"
        undo.hooks_path = True
        return "installed"
    folder = root / ".git" / "hooks"
    existing = {name for name in HOOK_NAMES if (folder / name).exists()}
    # The hooks are shared by all branches, the configuration is not: a branch
    # without one (main before the merge) must still take commits.
    argv = list(hooks.PYTHON_ENABLE)
    on_line("stdout", "$ " + " ".join(argv))
    try:
        done = tools.run(argv, cwd=root, on_line=on_line, timeout=120)
        ok = done.ok
    except Exception:  # noqa: BLE001 - a missing program is a failed install
        ok = False
    undo.hooks += [
        folder / name
        for name in HOOK_NAMES
        if name not in existing and (folder / name).is_file()
    ]
    return "installed" if ok else "failed"


def _add_types(
    tools: Tools,
    where: Path,
    addition: Mapping[str, Any],
    on_line: Callable[[str, str], None],
) -> None:
    """The `@types/...` packages for own npm packages without types, as when a project
    is created. Missing types are no reason to take the run back."""
    npm = program("npm")
    types = []
    for requirement in addition["extras"]:
        name = base_name("node", requirement)
        wanted = types_package(name)
        if name.startswith("@types/") or _ships_types(where, name):
            continue
        found = tools.capture([npm, "view", wanted, "name"], cwd=where)
        if found.ok and found.stdout.strip() == wanted:
            types.append(wanted)
    if types:
        argv = [npm, "install", "--save-dev", *types]
        on_line("stdout", "$ " + " ".join(argv))
        tools.run(argv, cwd=where, on_line=on_line, timeout=CHECK_TIMEOUT)


def _installs(plan: Plan) -> list[dict[str, Any]]:
    installs: list[dict[str, Any]] = []
    if plan.packages:
        installs.append({"tool": "uv", "packages": list(plan.packages)})
    added = {a["folder"]: [*a["runtime"], *a["dev"]] for a in plan.npm_add}
    for folder in dict.fromkeys([*plan.npm_folders, *added]):
        entry: dict[str, Any] = {"tool": "npm", "folder": folder}
        if folder in added:
            entry["packages"] = added[folder]
        installs.append(entry)
    if plan.go:
        installs.append({"tool": "go", "packages": list(plan.go)})
    if plan.cargo or "Cargo.toml" in {*plan.add, *plan.replace}:
        # Without additions this only brings `Cargo.lock` up to date.
        packages = [
            next(a for a in argv if not a.startswith("-")) for argv in plan.cargo
        ]
        installs.append({"tool": "cargo", "packages": packages})
    if plan.gradle:
        installs.append({"tool": "gradle", "packages": list(plan.gradle)})
    return installs


@dataclass
class _Undo:
    created: list[Path] = field(default_factory=list)
    made: list[Path] = field(default_factory=list)
    replaced: dict[Path, bytes] = field(default_factory=dict)
    hooks: list[Path] = field(default_factory=list)
    hooks_path: bool = False  # this run set `core.hooksPath`
    manifest: bytes | None = None
    branch: str | None = None
    previous: str | None = None


def _roll_back(tools: Tools, folder: Path, undo: _Undo) -> bool:
    """Take back everything this run did. True if all of it worked."""
    complete = True
    for path, data in reversed(list(undo.replaced.items())):
        try:
            _write_replacing(path, data)
        except OSError:
            complete = False
    if undo.hooks_path:
        unset = tools.capture(
            ["git", "config", "--unset", "core.hooksPath"], cwd=folder
        )
        complete = complete and unset.ok
    for path in reversed([*undo.hooks, *undo.created]):
        try:
            path.unlink(missing_ok=True)
        except OSError:
            complete = False
    for path in undo.made:
        if path.parent in undo.made or not path.exists():
            continue
        try:
            shutil.rmtree(path)  # a folder this run made, `node_modules` included
        except OSError:
            complete = False
    if undo.manifest is not None:
        try:
            _replace_manifest_bytes(folder, undo.manifest)
        except OSError:
            complete = False
    if undo.branch is not None and undo.previous is not None:
        back = tools.capture(["git", "switch", undo.previous], cwd=folder)
        if (
            not back.ok
            or not tools.capture(["git", "branch", "-d", undo.branch], cwd=folder).ok
        ):
            complete = False
    return complete


def _replace_manifest_bytes(root: Path, data: bytes) -> None:
    path = root / MANIFEST_PATH
    temp = path.with_name(path.name + ".tmp")
    try:
        temp.write_bytes(data)
        temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)


def retrofit_project(
    tools: Tools,
    template_dir: Path,
    folder: Path,
    manifest: Mapping[str, Any],
    raw_changes: Any,
    env: Any,
    *,
    run_checks: bool,
    emit: Emit,
    request_id: Any,
) -> dict[str, Any]:
    """The answer to `retrofit_project`: on a branch of its own, create, replace and
    merge the files of the plan, install what the changes need, record the new options
    and files in the manifest, then run the checks. Takes everything back if a step
    before the checks fails. Commits and pushes stay with the user."""

    def progress(**fields: Any) -> None:
        emit({"v": 1, "id": request_id, "type": "progress", **fields})

    def line(step: str) -> Callable[[str, str], None]:
        def send(stream: str, content: str) -> None:
            emit(
                {
                    "v": 1,
                    "id": request_id,
                    "type": "output",
                    "step": step,
                    "stream": stream,
                    "text": content,
                }
            )

        return send

    def failed(step: str, outcome: Any) -> RibError:
        return RibError(
            "step_failed",
            text("error.step_failed"),
            {"step": step, "exit_code": outcome.returncode, "output": outcome.tail},
        )

    changes = checked_changes(raw_changes, manifest)
    _set_holder(tools, folder, changes)
    progress(steps=[{"step": step, "status": "pending"} for step in STEPS])
    progress(step="check_state", status="started")
    git = _git_state(tools, folder)
    reason = _block_reason(git, False)
    if reason is not None:
        progress(step="check_state", status="failed")
        raise _blocked(reason)
    items = tool_items(manifest, changes, env)
    missing = [item for item in items if item["status"] == "error"]
    if missing:
        progress(step="check_state", status="failed")
        raise _blocked("tools_missing", tools=missing)
    root = folder.resolve()
    _refuse_present(root, manifest, changes)
    if changes.extra_packages and any(n in _ecosystems(manifest) for n in JVM):
        changes.pinned = []
        for requirement in changes.extra_packages:
            pinned = env.pinned_maven(requirement)
            if pinned is None:
                progress(step="check_state", status="failed")
                raise RibError(
                    "step_failed",
                    f"The newest version of {requirement} could not be looked up. "
                    "Check the connection, or give a version: group:artifact:version.",
                    {"step": "check_state", "rolled_back": True},
                )
            changes.pinned.append(pinned)
    undo = _Undo(previous=git["branch"])
    step = "check_state"
    try:
        with plan_retrofit(template_dir, folder, manifest, changes) as plan:
            if plan.empty:
                raise _blocked("nothing_to_change")
            progress(step="check_state", status="done")

            step = "create_branch"
            progress(step=step, status="started")
            undo.branch = _free_branch(tools, folder)
            if undo.branch is None:
                raise _blocked("branch_taken")
            _drop_merged(tools, folder, undo.branch)
            argv = ["git", "switch", "-c", undo.branch]
            line(step)("stdout", "$ " + " ".join(argv))
            switched = tools.run(argv, cwd=folder, on_line=line(step), timeout=60)
            if not switched.ok:
                undo.branch = None
                raise failed(step, switched)
            progress(step=step, status="done")

            step = "write_files"
            progress(step=step, status="started")
            snapshots = _snapshots(root, plan)
            for relative in plan.replace:
                target = root / relative
                if _digest(root, relative) != plan.old[relative]:
                    raise RibError(
                        "file_changed", text("error.file_changed"), {"path": relative}
                    )
                undo.replaced[target] = target.read_bytes()
                _write_replacing(target, (plan.source / relative).read_bytes())
                line(step)("stdout", f"Replaced {relative}")
            for relative, content in plan.merge.items():
                target = root / relative
                undo.replaced[target] = target.read_bytes()
                _write_replacing(target, content.encode("utf-8"))
                line(step)("stdout", f"Updated {relative}")
            for relative in plan.add:
                if _in_the_way(root, relative) is not None:
                    raise RibError(
                        "file_changed", text("error.file_changed"), {"path": relative}
                    )
                target = root / relative
                _make_folders(target.parent, undo.made)
                with target.open("xb") as handle:
                    undo.created.append(target)
                    handle.write((plan.source / relative).read_bytes())
                line(step)("stdout", f"Added {relative}")
            hooks.make_executable(root)
            progress(step=step, status="done")

            step = "install_packages"
            installs = _installs(plan)
            if installs or "precommit" in changes.options:
                progress(step=step, status="started")
            for install in installs:
                if install["tool"] == "uv":
                    kinds = catalog.catalog_kinds()
                    dev = [
                        n
                        for n in install["packages"]
                        if kinds.get(n) == "dev" or n in DEV_ONLY
                    ]
                    runtime = [n for n in install["packages"] if n not in dev]
                    commands = [
                        (["uv", "add", "--dev", *dev], root) if dev else None,
                        (["uv", "add", *runtime], root) if runtime else None,
                    ]
                elif install["tool"] == "cargo":
                    cargo = program("cargo")
                    commands = [([cargo, "add", *a], root) for a in plan.cargo]
                    commands.append(([cargo, "fetch"], root))
                elif install["tool"] == "gradle":
                    argv = expand_check(
                        ["gradlew", "classes", "testClasses", "--console=plain"], root
                    )
                    commands = [(argv, root)]
                elif install["tool"] == "go":
                    go = program("go")
                    commands = [([go, "get", name], root) for name in plan.go]
                    commands.append(([go, "mod", "download"], root))
                else:
                    where = root / install["folder"]
                    npm = program("npm")
                    commands = []
                    if install["folder"] in plan.npm_folders:
                        commands.append(([npm, "install"], where))
                    for addition in plan.npm_add:
                        if addition["folder"] != install["folder"]:
                            continue
                        for names, flags in (
                            (addition["runtime"], []),
                            (addition["dev"], ["--save-dev"]),
                        ):
                            if names:
                                argv = [npm, "install", *flags, *names]
                                commands.append((argv, where))
                for command in commands:
                    if command is None:
                        continue
                    argv, cwd = command
                    line(step)("stdout", "$ " + " ".join(argv))
                    outcome = tools.run(
                        argv, cwd=cwd, on_line=line(step), timeout=CHECK_TIMEOUT
                    )
                    if not outcome.ok:
                        _remember_new_locks(root, snapshots, undo)
                        raise failed(step, outcome)
            for addition in plan.npm_add:
                _add_types(tools, root / addition["folder"], addition, line(step))
            _remember_new_locks(root, snapshots, undo)
            hooks_state = None
            if "precommit" in changes.options:
                hooks_state = _install_hooks(tools, root, undo, line(step))
            if installs or "precommit" in changes.options:
                progress(step=step, status="done")
            else:
                progress(step=step, status="skipped")

            step = "write_manifest"
            progress(step=step, status="started")
            data = copy.deepcopy(plan.manifest)
            for relative in [*plan.add, *plan.replace]:
                data["files"][relative] = plan.digests[relative]
            for relative in plan.merge:
                # A merged package.json or build file stays "changed by you" for later updates,
                # so an update never replaces what the user added to it.
                data["files"][relative] = (
                    plan.digests[relative]
                    if relative in ("package.json", "build.gradle.kts")
                    else file_digest(root / relative)
                )
            if plan.cargo:
                data["files"]["Cargo.toml"] = plan.digests["Cargo.toml"]
            if (
                "pyproject.toml" in data["files"]
                and (root / "pyproject.toml").is_file()
            ):
                data["files"]["pyproject.toml"] = file_digest(root / "pyproject.toml")
            undo.manifest = (root / MANIFEST_PATH).read_bytes()
            _replace_manifest(root, data)
            line(step)("stdout", "Updated .rib/manifest.json")
            progress(step=step, status="done")
            answers = dict(plan.answers)
            folder_of_frontend = plan.folder_of_frontend
            # The README and the like never affect a check; only a file the checks use does.
            has_by_hand = any(item["reason"] != "never_taken" for item in plan.by_hand)
            package_by_hand = any(
                item["path"].endswith("package.json") for item in plan.by_hand
            )
            result_files = {
                "added": list(plan.add),
                "replaced": list(plan.replace),
                "merged": sorted(plan.merge),
                "scripts": list(plan.scripts),
                "by_hand": list(plan.by_hand),
                "skipped": list(plan.skip),
                "installed": list(dict.fromkeys(i["tool"] for i in installs)),
            }
    except RibError as error:
        error.details["rolled_back"] = _roll_back(tools, folder, undo)
        progress(step=step, status="failed")
        raise
    except Exception as error:  # noqa: BLE001 - never leak details of the unexpected
        complete = _roll_back(tools, folder, undo)
        progress(step=step, status="failed")
        raise RibError(
            "step_failed",
            text("error.step_failed"),
            {"step": step, "reason": type(error).__name__, "rolled_back": complete},
        ) from None

    hooks.record_executable(tools, root, plan.add)

    checks: list[dict[str, Any]] = []
    scratch = Path(tempfile.mkdtemp(prefix="rib-cargo-"))
    try:
        if run_checks:
            progress(step="run_checks", status="started")
            for name, argv, sub in _run_checks_for(
                answers, folder_of_frontend, scratch
            ):
                frontend_check = name in {"lint", "test", "build"}
                if frontend_check and package_by_hand:
                    checks.append({"name": name, "skipped": "by_hand"})
                    continue
                argv = expand_check(argv, root / sub if sub else root)
                line("run_checks")("stdout", "$ " + " ".join(argv))
                try:
                    outcome = tools.run(
                        argv,
                        cwd=root / sub if sub else root,
                        on_line=line("run_checks"),
                        timeout=CHECK_TIMEOUT,
                    )
                    passed = outcome.ok
                except Exception:  # noqa: BLE001 - a missing program is a failed check
                    passed = False
                entry: dict[str, Any] = {"name": name, "ok": passed}
                if not passed and has_by_hand:
                    entry["inconclusive"] = True
                checks.append(entry)
            progress(step="run_checks", status="done")
        else:
            progress(step="run_checks", status="skipped")
    finally:
        shutil.rmtree(scratch, ignore_errors=True)
    return {
        "branch": undo.branch,
        "previous_branch": undo.previous,
        **result_files,
        "hooks": hooks_state,
        "hooks_command": (
            None
            if hooks_state is None
            else hooks.PYTHON_ENABLE_COMMAND
            if answers.get("python")
            else hooks.ENABLE_COMMAND
        ),
        "checks": checks,
    }


def _snapshots(root: Path, plan: Plan) -> dict[Path, bytes | None]:
    """The files that the package managers rewrite, as they are before any of them runs."""
    names = ["pyproject.toml", "uv.lock", "package.json", "package-lock.json"]
    names += ["Cargo.toml", "Cargo.lock", "go.mod", "go.sum"]
    folder = plan.folder_of_frontend
    names += [
        f"{folder}/package.json".lstrip("/"),
        f"{folder}/package-lock.json".lstrip("/"),
    ]
    saved: dict[Path, bytes | None] = {}
    for name in names:
        path = root / name
        try:
            saved[path] = path.read_bytes() if path.is_file() else None
        except OSError:
            saved[path] = None
    return saved


def _remember_new_locks(
    root: Path, snapshots: Mapping[Path, bytes | None], undo: _Undo
) -> None:
    """After an install: remember what it changed or made, so that a later failure can
    take it back (lock files that did not exist are deleted, the others rewritten)."""
    for path, before in snapshots.items():
        if path.is_symlink() or not path.is_file():
            continue
        if before is None:
            if path not in undo.created:
                undo.created.append(path)
        elif path not in undo.replaced:
            undo.replaced[path] = before
