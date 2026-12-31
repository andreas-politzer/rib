"""Render the Copier template into a project folder.

The template only renders files. It has no tasks, no migrations and no Jinja
extensions, and Copier runs without `--trust`. Every command (uv, git, gh,
docker) runs from the engine, never from the template.
"""

from __future__ import annotations

import hashlib
import json
import shutil
import tempfile
from collections.abc import Mapping
from pathlib import Path
from typing import Any

from copier import run_copy

from rib.backends import BACKENDS, backend_of
from rib.catalog import (
    DEFAULT_PYTHON,
    backend_go_min,
    backend_java_min,
    backend_rust_min,
    project_node_min,
    sqlite_rust_min,
)
from rib.draft import addons_of
from rib.errors import RibError
from rib.names import (
    Names,
    crate_name,
    default_desktop_identifier,
    derive_names,
    go_module,
)

# The template lives next to the source tree. Packaging (Tauri sidecar) will
# need another lookup; until then `Engine` takes the directory as a parameter.
DEFAULT_TEMPLATE_DIR = Path(__file__).resolve().parent / "template"

FRONTEND_DIR = "frontend"
API_PORT = "8000"


def frontend_templates_root(template_dir: Path) -> Path:
    """The frontend templates lie next to the Python template (`template_frontend`),
    one folder per framework."""
    return template_dir.with_name(f"{template_dir.name}_frontend")


def frontend_template_dir(template_dir: Path, framework: str = "react") -> Path:
    """The Copier template of one frontend framework (`template_frontend/<framework>`)."""
    return frontend_templates_root(template_dir) / framework


def frontend_docker_template_dir(template_dir: Path) -> Path:
    """The Docker files shared by all frontend frameworks (`template_frontend/_docker`)."""
    return frontend_templates_root(template_dir) / "_docker"


def frontend_desktop_template_dir(template_dir: Path) -> Path:
    """The Tauri files shared by all frontend frameworks (`template_frontend/_desktop`)."""
    return frontend_templates_root(template_dir) / "_desktop"


def backend_template_dir(template_dir: Path, language: str) -> Path:
    """The Copier template of a backend language other than Python, which is part of
    the main template (`template_backend/<language>`)."""
    return template_dir.with_name(f"{template_dir.name}_backend") / language


def frontend_dir_of(ecosystems: list[str]) -> str:
    """Where the frontend files go: the project root, or `frontend/` next to a
    backend."""
    both = backend_of(ecosystems) is not None and "frontend" in ecosystems
    return FRONTEND_DIR if both else ""


# Licenses whose text the template itself carries. The others are written by
# the engine from the texts Rib ships in `licenses/`.
TEMPLATE_LICENSES = frozenset({"MIT"})
BUNDLED_LICENSES = frozenset({"Apache-2.0", "GPL-3.0"})
LICENSE_DIR = Path(__file__).with_name("licenses")

STAGING_PREFIX = ".rib-staging-"


def copier_answers(
    draft: Mapping[str, Any],
    names: Names,
    *,
    uv_build_range: str | None = None,
    copyright_holder: str = "",
    year: int | None = None,
) -> dict[str, Any]:
    """Map a validated draft to the answers of `template/copier.yml`."""
    options = draft["template_options"]
    github = draft["github"]
    ecosystems = draft.get("ecosystems") or ["python"]
    backend = backend_of(ecosystems)
    answers: dict[str, Any] = {
        "project_name": draft["project_name"],
        "slug": names.slug,
        "package": names.package,
        "description": github.get("description") or "",
        "readme_intro": draft.get("readme_intro") or "",
        "python_version": options.get("python_version") or DEFAULT_PYTHON,
        "addons": addons_of(options),
        "ci": bool(options.get("ci")),
        "dockerfile": bool(options.get("dockerfile")),
        "agents_md": bool(options.get("agents_md")),
        "precommit": bool(options.get("precommit")),
        "dependabot": bool(options.get("dependabot")),
        "postgres": bool(options.get("postgres")),
        "sqlite": bool(options.get("sqlite")),
        "python": "python" in ecosystems,
        "node": "node" in ecosystems,
        "rust": "rust" in ecosystems,
        "rust_min": backend_rust_min(),
        "sqlite_rust_min": sqlite_rust_min(),
        "go": "go" in ecosystems,
        "go_min": backend_go_min(),
        "go_module": go_module(names.slug),
        "java": "java" in ecosystems,
        "kotlin": "kotlin" in ecosystems,
        "java_version": backend_java_min(),
        "frontend": "frontend" in ecosystems,
        "frontend_dir": frontend_dir_of(ecosystems),
        "frontend_framework": options.get("frontend_framework") or "react",
        "frontend_addons": list(options.get("frontend_addons") or []),
        "node_min": project_node_min(
            ecosystems,
            options.get("frontend_framework") or "react",
            options.get("frontend_addons") or [],
        ),
        "api_proxy": backend is not None
        and "frontend" in ecosystems
        and backend.api_addon in addons_of(options),
        "api_port": API_PORT,
        "desktop": "desktop" in ecosystems,
        "desktop_identifier": options.get("desktop_identifier")
        or default_desktop_identifier(names.slug),
        "crate_name": crate_name(names.slug),
        "license": github.get("license") or "none",
        "copyright_holder": copyright_holder,
    }
    if uv_build_range:
        answers["uv_build_range"] = uv_build_range
    if year is not None:
        answers["year"] = str(year)
    return answers


def render_fingerprint(draft: Mapping[str, Any]) -> str:
    """Identify everything in a draft that decides which files are created. Two drafts
    with the same fingerprint give the same project folder; the packages, GitHub,
    Docker and the apps to open are not part of it."""
    answers = copier_answers(draft, derive_names(draft["project_name"]))
    parts = {"answers": answers, "folders": list(draft["folders"])}
    blob = json.dumps(parts, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(blob.encode("utf-8")).hexdigest()[:16]


def render_template(
    template_dir: Path, destination: Path, answers: Mapping[str, Any]
) -> None:
    """Run Copier into `destination` (which must not exist yet)."""
    try:
        run_copy(
            str(template_dir),
            str(destination),
            data=dict(answers),
            defaults=True,
            overwrite=False,
            quiet=True,
            unsafe=False,
            cleanup_on_error=True,
        )
    except Exception as exc:  # Copier raises many error types.
        raise RibError(
            "step_failed",
            "The project template could not be rendered.",
            {"step": "create_project", "reason": str(exc)[:500]},
        ) from exc


def render_project(template_dir: Path, root: Path, answers: Mapping[str, Any]) -> None:
    """Render the whole project into `root` (which must not exist yet): the main
    template, then the frontend template into the project root or `frontend/`."""
    render_template(template_dir, root, answers)
    for language, backend in BACKENDS.items():
        if backend.template is not None and answers.get(language):
            folder = backend_template_dir(template_dir, backend.template)
            render_template(folder, root, answers)
    if answers.get("frontend"):
        folder = root / str(answers.get("frontend_dir") or "")
        render_template(
            frontend_template_dir(template_dir, str(answers["frontend_framework"])),
            folder,
            answers,
        )
        if answers.get("dockerfile"):
            render_template(frontend_docker_template_dir(template_dir), folder, answers)
        if answers.get("desktop"):
            render_template(
                frontend_desktop_template_dir(template_dir), folder, answers
            )
    _use_unix_line_endings(root)


def _use_unix_line_endings(root: Path) -> None:
    """Make every text file end its lines with LF.

    Template files without `.jinja` are copied byte for byte. If the template
    was checked out on Windows with CRLF, new projects would get CRLF and Biome
    would reject them; rendered `.jinja` files already come out with LF.
    """
    for path in root.rglob("*"):
        if not path.is_file():
            continue
        data = path.read_bytes()
        if b"\r\n" in data and b"\0" not in data:
            path.write_bytes(data.replace(b"\r\n", b"\n"))


def add_extra_folders(project_dir: Path, folders: list[str]) -> None:
    """Create each extra folder with a `.gitkeep` (paths were validated)."""
    for relative in folders:
        folder = project_dir / relative
        folder.mkdir(parents=True, exist_ok=True)
        (folder / ".gitkeep").touch()


def create_project_dir(
    template_dir: Path,
    target: Path,
    answers: Mapping[str, Any],
    folders: list[str],
) -> None:
    """Render into a staging folder, then move it to `target` in one step.

    A failure never leaves a half-finished target behind, and an existing
    target is never touched.
    """
    if target.exists() or target.is_symlink():
        raise RibError(
            "target_exists",
            "The target folder already exists and is never overwritten.",
            {"target": str(target)},
        )
    target.parent.mkdir(parents=True, exist_ok=True)
    staging = Path(tempfile.mkdtemp(prefix=STAGING_PREFIX, dir=target.parent))
    try:
        rendered = staging / "project"
        render_project(template_dir, rendered, answers)
        add_extra_folders(rendered, folders)
        rendered.rename(target)
    finally:
        shutil.rmtree(staging, ignore_errors=True)


def preview_tree(
    template_dir: Path,
    draft: Mapping[str, Any],
    names: Names,
    *,
    copyright_holder: str = "",
) -> dict[str, Any]:
    """The file tree the engine would create, rendered in a temp folder."""
    answers = copier_answers(draft, names, copyright_holder=copyright_holder)
    with tempfile.TemporaryDirectory(prefix="rib-preview-") as scratch:
        root = Path(scratch) / names.folder
        render_project(template_dir, root, answers)
        add_extra_folders(root, list(draft.get("folders") or []))
        license_key = answers["license"]
        if license_key != "none" and license_key not in TEMPLATE_LICENSES:
            (root / "LICENSE").touch()
        return _tree(root, names.folder)


def _tree(path: Path, name: str) -> dict[str, Any]:
    children = sorted(path.iterdir(), key=lambda p: (not p.is_dir(), p.name))
    return {
        "name": name,
        "type": "dir",
        "children": [
            _tree(child, child.name)
            if child.is_dir()
            else {"name": child.name, "type": "file"}
            for child in children
        ],
    }
