"""A new project from a card in the chat (docs/contract.md, section 3.10).

The draft is handed to the inbox as before; where the chat shows cards and the user has
allowed it, a card can also generate it. Only on this computer: what the draft wants on
GitHub or Docker Hub stays out and follows with its own cards.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from .check import check_draft, check_target, display_path
from .engine import Engine
from .names import derive_names


def local_only(draft: dict[str, Any]) -> dict[str, Any]:
    """What a card runs: nothing leaves the computer, and no program is opened that
    the chat did not ask for (the app's setting does not count here)."""
    github = {**draft["github"], "create": False, "push": False}
    apps = draft["apps_to_open"] or []
    return {**draft, "github": github, "docker_push": [], "apps_to_open": apps}


def propose_project(engine: Engine, draft_id: str) -> dict[str, Any]:
    """{"card": True, "proposal_id"} or, if it cannot be generated as it is, the check
    that stands in the way (its id only: the text may hold paths)."""
    record = engine.store.get(draft_id)
    draft = local_only(record["draft"])
    names = derive_names(draft["project_name"])
    target = engine.next_target(names.folder)
    env = engine.environment()
    checked = check_draft(draft, target, env)
    if not checked["can_generate"]:
        return {"card": False, "blocked": checked["blocking_item"]}
    path = str(check_target(target, env.project_root).path)
    proposal_id = engine.proposals.save(
        path,
        draft["project_name"],
        {"draft_id": draft_id},
        kind="project",
        preview=_preview(engine, record["draft"], display_path(Path(path))),
        fingerprint=project_fingerprint(engine, draft_id, path),
    )
    return {"card": True, "proposal_id": proposal_id}


def project_fingerprint(engine: Engine, draft_id: str, path: str) -> str:
    """Bound to this revision of the draft and to a target that is still as it was."""
    record = engine.store.get(draft_id)
    state = check_target(path, engine.environment().project_root).state
    return f"{record['revision']}:{record['status']}:{state}"


def _preview(engine: Engine, draft: dict[str, Any], target: str) -> dict[str, Any]:
    labels = engine.app_labels() if draft["apps_to_open"] else {}
    options = draft["template_options"]
    return {
        "target": target,
        "open": [labels[app] for app in draft["apps_to_open"] or []],
        "parts": draft["ecosystems"],
        "addons": [*options["addons"], *options["frontend_addons"]],
        "features": sorted(key for key, value in options.items() if value is True),
        "framework": options.get("frontend_framework")
        if "frontend" in draft["ecosystems"]
        else None,
        "license": options.get("license"),
        "packages": [
            *draft["catalog_packages"],
            *draft["frontend_catalog_packages"],
        ],
        "extra": [*draft["extra_packages"], *draft["frontend_extra_packages"]],
        "suggested": draft["suggested_extra_packages"],
        "github_later": bool(draft["github"]["create"]),
        "dockerhub_later": "dockerhub" in draft["docker_push"],
        "ghcr_later": "ghcr" in draft["docker_push"],
    }
