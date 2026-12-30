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
from pathlib import Path
from typing import Any

from . import catalog, hooks
from .backends import (
    BACKENDS,
    GO_POSTGRES,
    JVM,
    PYTHON_POSTGRES,
    addon_backend,
    backend_of,
    expand_check,
)
from .check import _backend_item, _desktop_item, _frontend_item
from .draft import ADDONS, ECOSYSTEMS, FRONTEND_ADDONS, FRONTEND_FRAMEWORKS
from .errors import RibError
from .manifest import (
    MANIFEST_PATH,
    file_digest,
    project_files,
    schema_version_for,
)
from .messages import text
from .names import default_desktop_identifier, derive_names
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

    def shown(self) -> dict[str, Any]:
        return {
            "options": self.options,
            "ecosystems": self.ecosystems,
            "addons": self.addons,
            "frontend_addons": self.frontend_addons,
            "frontend_framework": self.frontend_framework,
            "desktop_identifier": self.desktop_identifier,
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
        "options": [
            name
            for name in RETROFIT_OPTIONS
            if template.get(name) is not True
            and (backend is not None or name != "postgres")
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
    if not (
        changes.options
        or changes.ecosystems
        or changes.addons
        or changes.frontend_addons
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
    if "postgres" in changes.options and backend_of(ecosystems) is None:
        raise _blocked("option_needs_backend")
    state = available(manifest)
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
    packages = _new_packages(changes)
    if packages:
        listed = options.get("catalog_packages")
        listed = listed if isinstance(listed, list) else []
        options["catalog_packages"] = [
            *listed,
            *(name for name in packages if name not in listed),
        ]
    return data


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
    folder_of_frontend: str = ""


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
        if postgres and new_answers.get("go"):
            plan.go = [GO_POSTGRES]
        plan.packages = [
            *_new_packages(changes),
            *([PYTHON_POSTGRES] if postgres and python else []),
            *(["pre-commit"] if "precommit" in changes.options and python else []),
        ]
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
    reduced = Changes(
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
    if len(choices) == 1:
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
            changes.addons or "postgres" in changes.options
        ):
            items.append(_backend_item(language, env))
    if "frontend" in changes.ecosystems or changes.frontend_addons:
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
    return items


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
        "available": available(manifest),
        "defaults": {
            "frontend_framework": "react",
            "desktop_identifier": default_desktop_identifier(
                derive_names(str(manifest["options"].get("project_name") or "")).slug
            ),
            "existing_frontend_framework": template.get("frontend_framework"),
        },
        "changes": None,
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
    result["changes"] = changes.shown()
    reason: str | None = _block_reason(git, False)
    try:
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
            nothing = not (plan.add or plan.replace or plan.merge)
    except RibError as error:
        if error.code != "refit_blocked":
            raise
        result["blocked"] = reason or str(error.details.get("reason"))
        result["blocked_details"] = {
            key: value for key, value in error.details.items() if key != "reason"
        }
        return result
    items = tool_items(manifest, changes, env)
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


def _installs(plan: Plan) -> list[dict[str, Any]]:
    installs: list[dict[str, Any]] = []
    if plan.packages:
        installs.append({"tool": "uv", "packages": list(plan.packages)})
    installs += [{"tool": "npm", "folder": folder} for folder in plan.npm_folders]
    if plan.go:
        installs.append({"tool": "go", "packages": list(plan.go)})
    if plan.cargo or "Cargo.toml" in {*plan.add, *plan.replace}:
        # Without additions this only brings `Cargo.lock` up to date.
        packages = [
            next(a for a in argv if not a.startswith("-")) for argv in plan.cargo
        ]
        installs.append({"tool": "cargo", "packages": packages})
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
    undo = _Undo(previous=git["branch"])
    step = "check_state"
    try:
        with plan_retrofit(template_dir, folder, manifest, changes) as plan:
            if not (plan.add or plan.replace or plan.merge):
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
                elif install["tool"] == "go":
                    go = program("go")
                    commands = [([go, "get", name], root) for name in plan.go]
                    commands.append(([go, "mod", "download"], root))
                else:
                    commands = [
                        ([program("npm"), "install"], root / install["folder"]),
                    ]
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
