"""The project manifest `.rib/manifest.json` (docs/contract.md, section 1.7).

Rib writes it into every new project and commits it with the first commit. It
records how the project was made, so that later versions of Rib can recognise the
project and tell which files are still as the template made them: that is what a
safe update needs. It never holds anything that belongs to one machine or one
account: no absolute path, no GitHub or Docker Hub name, no token.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Collection, Mapping, Sequence
from importlib import metadata
from pathlib import Path
from typing import Any

from .backends import backend_of

# The newest manifest version Rib reads. A project is written with the oldest version
# that holds it, so that an older Rib can still use it (docs/contract.md, 5.10).
SCHEMA_VERSION = 3
MANIFEST_PATH = Path(".rib") / "manifest.json"
# Folders whose content Rib or the user's tools create later, never the template.
SKIPPED_FOLDERS = frozenset(
    {".git", ".rib", ".venv", "node_modules", "dist", "__pycache__"}
)
# The draft fields that describe the project itself. Everything else (GitHub, Docker
# Hub, the apps to open, the preset it started from) is about one run and one machine.
OPTION_KEYS = (
    "ecosystems",
    "project_name",
    "readme_intro",
    "template_options",
    "catalog_packages",
    "extra_packages",
    "frontend_catalog_packages",
    "frontend_extra_packages",
    "folders",
)


def rib_version() -> str | None:
    """The installed version of Rib, or None where the package data is missing."""
    try:
        return metadata.version("rib")
    except metadata.PackageNotFoundError:
        return None


def file_digest(path: Path) -> str:
    """SHA-256 of a file with Windows line endings read as Unix ones, so a checkout
    with `autocrlf` still matches what Rib wrote."""
    data = path.read_bytes().replace(b"\r\n", b"\n")
    return hashlib.sha256(data).hexdigest()


def project_files(root: Path) -> dict[str, str]:
    """Relative path (always with `/`) to digest, for the files in the project."""
    files: dict[str, str] = {}
    for path in sorted(root.rglob("*")):
        relative = path.relative_to(root)
        if any(part in SKIPPED_FOLDERS for part in relative.parts[:-1]):
            continue
        if path.is_file() and not path.is_symlink():
            files[relative.as_posix()] = file_digest(path)
    return files


def schema_version_for(ecosystems: Sequence[str]) -> int:
    backend = backend_of(ecosystems)
    return backend.manifest_schema if backend else 1


def build_manifest(
    root: Path,
    draft: Mapping[str, Any],
    *,
    template_revision: str,
    render: Mapping[str, Any],
) -> dict[str, Any]:
    options = {key: draft[key] for key in OPTION_KEYS if key in draft}
    github = draft.get("github") or {}
    options["description"] = github.get("description") or ""
    # The license only with a chosen one; never the holder's name (docs/contract.md, 5.10)
    options["license"] = github.get("license")
    return {
        "schema_version": schema_version_for(draft.get("ecosystems") or ["python"]),
        "rib_version": rib_version(),
        "template_revision": template_revision,
        "render": dict(render),
        "options": options,
        "files": project_files(root),
    }


def manifest_text(manifest: Mapping[str, Any]) -> str:
    """The text of the manifest file."""
    return json.dumps(manifest, indent=2, sort_keys=True, ensure_ascii=False) + "\n"


def write_manifest(root: Path, manifest: Mapping[str, Any]) -> None:
    path = root / MANIFEST_PATH
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="\n") as handle:
        handle.write(manifest_text(manifest))


def read_manifest(root: Path) -> dict[str, Any] | None:
    path = root / MANIFEST_PATH
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) and "files" in data else None


def refresh_digests(root: Path, keep: Collection[str] = ()) -> bool:
    """Record the digests of the listed files as they are now.

    Rib's own install steps change a few of them after the template was rendered
    (`uv add` rewrites `pyproject.toml`). Taking the digests just before the first
    commit makes that state the starting point, and nothing else is added to the list.
    `keep` names files whose digest stays that of the template: Rib added packages the
    person chose to them, so they count as changed and an update never replaces them.
    Returns False when there is no manifest.
    """
    manifest = read_manifest(root)
    if manifest is None:
        return False
    manifest["files"] = {
        name: file_digest(root / name)
        for name in manifest["files"]
        if (root / name).is_file() and name not in keep
    } | {name: digest for name, digest in manifest["files"].items() if name in keep}
    write_manifest(root, manifest)
    return True
