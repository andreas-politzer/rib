"""Build the data of the review page (`check_draft`, docs/contract.md section 5.3).

This module only reads. Everything that looks at the machine (Git identity, `gh`,
installed apps, the template revision, the file tree) comes in through the
`Environment` interface, so the logic can be tested without touching the system.
"""

from __future__ import annotations

from collections.abc import Collection, Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal, Protocol

from .draft import validate_draft
from .errors import RibError
from .names import Names, derive_names

APP_LABELS = {"warp": "Warp", "editor": "Editor", "finder": "Finder", "docker": "Docker Desktop"}

TargetState = Literal["free", "exists", "outside_root"]


class Environment(Protocol):
    """Everything `check_draft` needs to know about the machine and the template."""

    project_root: Path
    default_apps: Collection[str]
    catalog: Mapping[str, str]  # catalog id -> "runtime" or "dev"
    preset_ids: Collection[str]

    def template_revision(self) -> str: ...

    def preset_revision(self, preset_id: str) -> str | None: ...

    def git_identity_ok(self) -> bool: ...

    def gh_authenticated(self) -> bool: ...

    def app_available(self, app: str) -> bool: ...

    def preview_tree(self, draft: dict[str, Any], names: Names) -> dict[str, Any] | None: ...


@dataclass(frozen=True)
class TargetCheck:
    state: TargetState
    path: Path


def display_path(path: Path) -> str:
    """Show a path with `~` for the home folder."""
    try:
        return "~/" + path.relative_to(Path.home()).as_posix()
    except ValueError:
        return str(path)


def check_target(target_dir: str, project_root: Path) -> TargetCheck:
    """Say whether a target folder is free, taken or outside the project root. Never writes."""
    raw = Path(target_dir).expanduser()
    path = raw.resolve(strict=False)
    root = project_root.expanduser().resolve(strict=False)
    if path == root or not path.is_relative_to(root):
        return TargetCheck("outside_root", path)
    if path.exists() or raw.is_symlink():
        return TargetCheck("exists", path)
    return TargetCheck("free", path)


def _item(item_id: str, label: str, status: str, detail: str, **extra: Any) -> dict[str, Any]:
    return {"id": item_id, "label": label, "status": status, "detail": detail, **extra}


def _target_item(target: TargetCheck) -> dict[str, Any]:
    shown = display_path(target.path)
    if target.state == "outside_root":
        return _item("target", "Zielpfad", "error", f"{shown} liegt außerhalb der Projektwurzel.")
    if target.state == "exists":
        return _item("target", "Zielpfad", "error", f"{shown} existiert bereits und wird nie überschrieben.")
    return _item("target", "Zielpfad", "ok", f"{shown} (frei)")


def _template_item(draft: dict[str, Any], env: Environment) -> dict[str, Any]:
    current = env.template_revision()
    preset = draft["based_on_preset"]
    if preset is not None:
        recipe_revision = env.preset_revision(preset)
        if recipe_revision != current:
            known = recipe_revision or "unbekannt"
            return _item(
                "template",
                "Vorlage",
                "warning",
                f"Das geladene Rezept stammt von Revision {known}, aktuell ist {current}.",
            )
    return _item("template", "Vorlage", "ok", f"Revision {current}")


def _filetree_item(draft: dict[str, Any], names: Names, env: Environment) -> dict[str, Any]:
    tree = env.preview_tree(draft, names)
    if tree is None:
        return _item("filetree", "Dateibaum", "warning", "Die Vorschau ist noch nicht verfügbar.")
    files, folders = _count(tree)
    return _item("filetree", "Dateibaum", "ok", f"{files} Dateien, {folders} Ordner", tree=tree)


def _count(node: dict[str, Any]) -> tuple[int, int]:
    files = folders = 0
    for child in node.get("children", []):
        if child["type"] == "dir":
            folders += 1
            sub_files, sub_folders = _count(child)
            files += sub_files
            folders += sub_folders
        else:
            files += 1
    return files, folders


def _packages_item(draft: dict[str, Any], env: Environment) -> dict[str, Any]:
    chosen = draft["catalog_packages"]
    runtime = [name for name in chosen if env.catalog.get(name) == "runtime"]
    dev = [name for name in chosen if env.catalog.get(name) == "dev"]
    return _item(
        "packages",
        "Pakete",
        "ok",
        f"{len(chosen)} Pakete",
        runtime=runtime,
        dev=dev,
        inactive_suggestions=list(draft["suggested_extra_packages"]),
    )


def _folders_item(draft: dict[str, Any]) -> dict[str, Any]:
    folders = list(draft["folders"])
    detail = ", ".join(folders) if folders else "keine"
    return _item("folders", "Zusatzordner", "ok", detail, folders=folders)


def _git_item(env: Environment) -> dict[str, Any]:
    if env.git_identity_ok():
        return _item("git", "Git", "ok", "git init und ein Commit (user.name und user.email vorhanden)")
    return _item("git", "Git", "error", "Git-Name oder E-Mail fehlt (user.name, user.email).")


def _github_item(draft: dict[str, Any], env: Environment) -> dict[str, Any]:
    github = draft["github"]
    if not github["create"]:
        return _item("github", "GitHub", "ok", "Kein GitHub-Repo, nur lokal.")
    visibility = "öffentlich" if github["visibility"] == "public" else "privat"
    push = "ersten Commit pushen" if github["push"] else "nicht pushen"
    detail = f"Repo {github['repo_name']}, {visibility}, {push}"
    if not env.gh_authenticated():
        return _item("github", "GitHub", "error", "GitHub ist nicht angemeldet (gh auth login).")
    return _item("github", "GitHub", "ok", detail, highlight=github["visibility"] == "public")


def _docker_item() -> dict[str, Any]:
    return _item("docker_image", "Docker-Image", "ok", "Ziel ghcr.io, nur mit deiner vorhandenen Anmeldung")


def _apps_item(draft: dict[str, Any], env: Environment) -> dict[str, Any]:
    wanted = draft["apps_to_open"] if draft["apps_to_open"] is not None else list(env.default_apps)
    missing = [app for app in wanted if not env.app_available(app)]
    present = [app for app in wanted if app not in missing]
    shown = ", ".join(APP_LABELS[app] for app in present) or "nichts"
    if missing:
        names = ", ".join(APP_LABELS[app] for app in missing)
        return _item("apps", "Danach öffnen", "warning", f"{names} wurde nicht gefunden und wird nicht geöffnet.")
    return _item("apps", "Danach öffnen", "ok", shown)


def check_draft(raw_draft: Any, target_dir: str, env: Environment) -> dict[str, Any]:
    """Return the review page data. Raises `RibError` if the draft itself is invalid."""
    draft = validate_draft(raw_draft, catalog_ids=set(env.catalog), preset_ids=set(env.preset_ids))
    names = derive_names(draft["project_name"])
    target = check_target(target_dir, env.project_root)

    items = [
        _target_item(target),
        _template_item(draft, env),
        _filetree_item(draft, names, env),
        _packages_item(draft, env),
        _folders_item(draft),
        _git_item(env),
        _github_item(draft, env),
    ]
    if draft["docker_push"]:
        items.append(_docker_item())
    items.append(_apps_item(draft, env))

    blocking = next((item for item in items if item["status"] == "error"), None)
    return {
        "can_generate": blocking is None,
        "blocking_message": blocking["detail"] if blocking else None,
        "items": items,
    }


__all__ = ["Environment", "RibError", "TargetCheck", "check_draft", "check_target", "display_path"]
