"""Single packages for a project that exists already (contract 5.19).

Rib only adds: what the project declares already is shown as present and cannot be
chosen, nothing is removed or upgraded. Reading is best effort: a file that cannot be
read declares nothing.
"""

from __future__ import annotations

import json
import re
import tomllib
from collections.abc import Sequence
from pathlib import Path
from typing import Any

from .catalog import catalog_entries, catalog_names
from .packages import base_name

GRADLE_FILE = "build.gradle.kts"
_GRADLE_LINE = re.compile(
    r"""^\s*(?:implementation|testImplementation|api|runtimeOnly|compileOnly)
        \s*\(\s*(?:platform\()?["']([^"':]+:[^"':]+)""",
    re.VERBOSE | re.MULTILINE,
)


def _text(path: Path) -> str:
    try:
        if path.is_symlink() or not path.is_file():
            return ""
        return path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        return ""


def _toml(path: Path) -> dict[str, Any]:
    try:
        return tomllib.loads(_text(path))
    except tomllib.TOMLDecodeError:
        return {}


def _keys(data: Any, *names: str) -> list[tuple[str, Any]]:
    found: list[tuple[str, Any]] = []
    for name in names:
        table = data.get(name) if isinstance(data, dict) else None
        if isinstance(table, dict):
            found += table.items()
    return found


def declared(language: str, folder: Path) -> set[str]:
    """The names of the packages the project in `folder` declares itself, in the form
    `packages.base_name` compares them in."""
    if language == "node":
        try:
            data = json.loads(_text(folder / "package.json") or "{}")
        except ValueError:
            return set()
        names = [n for n, _ in _keys(data, "dependencies", "devDependencies")]
    elif language == "python":
        data = _toml(folder / "pyproject.toml")
        project = data.get("project")
        project = project if isinstance(project, dict) else {}
        lists = [project.get("dependencies")]
        for _, group in _keys(data, "dependency-groups"):
            lists.append(group)
        for _, group in _keys(project, "optional-dependencies"):
            lists.append(group)
        names = [
            item.split(";")[0].replace(" ", "")
            for entries in lists
            if isinstance(entries, list)
            for item in entries
            if isinstance(item, str)
        ]
    elif language == "rust":
        data = _toml(folder / "Cargo.toml")
        names = [
            spec.get("package", name) if isinstance(spec, dict) else name
            for name, spec in _keys(
                data, "dependencies", "dev-dependencies", "build-dependencies"
            )
        ]
    elif language == "go":
        names = []
        block = False
        for line in _text(folder / "go.mod").splitlines():
            words = line.split()
            if words[:2] == ["require", "("]:
                block = True
            elif block and words[:1] == [")"]:
                block = False
            elif block and words and not words[0].startswith("//"):
                names.append(words[0])
            elif words[:1] == ["require"] and len(words) > 2:
                names.append(words[1])
    else:
        names = _GRADLE_LINE.findall(_text(folder / GRADLE_FILE))
    return {base_name(language, name) for name in names}


def present_ids(language: str, folder: Path) -> list[str]:
    """The catalog packages of this language that the project has already."""
    have = declared(language, folder)
    return sorted(i for name, i in catalog_names(language).items() if name in have)


def names_of(language: str, ids: Sequence[str]) -> list[str]:
    """Install names of catalog ids, in the comparing form."""
    return [
        base_name(language, entry.get("package", entry["id"]))
        for entry in catalog_entries(ids)
    ]


def gradle_lines(ids: Sequence[str], pinned: Sequence[str]) -> list[str]:
    wanted = [(e["package"], e["kind"]) for e in catalog_entries(ids)]
    wanted += [(coordinate, "runtime") for coordinate in pinned]
    return [
        f"    {'testImplementation' if kind == 'dev' else 'implementation'}"
        f'("{coordinate}")'
        for coordinate, kind in wanted
    ]


def with_gradle_lines(text: str, lines: Sequence[str]) -> str | None:
    """`text` with `lines` at the end of its plain `dependencies {` block, or None
    where there is no such block."""
    newline = "\r\n" if "\r\n" in text else "\n"
    rows = text.replace("\r\n", "\n").split("\n")
    try:
        start = rows.index("dependencies {")
        end = rows.index("}", start)
    except ValueError:
        return None
    rows[end:end] = lines
    return newline.join(rows)
