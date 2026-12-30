"""The commands of one project, for "My projects" (docs/contract.md, section 5.6).

They are derived from the manifest alone. Rib shows them and never runs them."""

from __future__ import annotations

import shlex
import sys
import unicodedata
from pathlib import Path
from typing import Any

from . import hooks
from .backends import JVM
from .errors import RibError
from .names import derive_names

BACKENDS = ("python", "node", "rust", "go", "java", "kotlin")
FRONTEND_FOLDER = "frontend"
ENV_LOAD = "set -a; source .env; set +a"
ENV_FILE = "cp -n .env.example .env"
ENV_FILE_WINDOWS = "if (!(Test-Path .env)) { cp .env.example .env }"


def _change_folder(folder: Path) -> str | None:
    path = str(folder)
    # A line break or a format character would make the copied line something else.
    if any(unicodedata.category(char).startswith("C") for char in path):
        return None
    if sys.platform == "win32":
        return f'cd "{path}"'
    return f"cd {shlex.quote(path)}"


def _backend(language: str, addons: list[str], slug: str) -> dict[str, str]:
    if language == "python":
        if "api" in addons:
            start = f"uv run {slug}-api"
        elif "mcp_server" in addons:
            start = f"uv run {slug}-mcp"
        else:
            start = f"uv run {slug}"
        return {
            "install": "uv sync",
            "start": start,
            "test": "uv run pytest",
            "lint": "uv run ruff check .",
        }
    if language == "node":
        return {
            "install": "npm install",
            "start": "npm run api" if "hono" in addons else "npm start",
            "test": "npm test",
            "lint": "npm run lint",
        }
    if language == "rust":
        return {
            "start": "cargo run --bin api" if "axum" in addons else "cargo run",
            "test": "cargo test",
            "lint": "cargo clippy --all-targets -- -D warnings",
        }
    if language in JVM:
        return {
            "start": (
                "./gradlew api"
                if "javalin" in addons or "ktor" in addons
                else "./gradlew run"
            ),
            "test": "./gradlew test",
            "lint": "./gradlew spotlessCheck",
        }
    return {
        "start": "go run ./cmd/api" if "nethttp" in addons else "go run .",
        "test": "go test ./...",
        "lint": "go vet ./...",
    }


def commands(
    folder: Path,
    project_name: str,
    ecosystems: list[str],
    addons: list[str],
    extras: list[str],
) -> list[dict[str, str]]:
    """`[{"id", "command"}]` in the order one would type them. The app names them."""
    try:
        slug = derive_names(project_name).slug
    except RibError:
        return []
    language = next((name for name in BACKENDS if name in ecosystems), None)
    postgres = "postgres" in extras and language is not None
    dockerfile = "dockerfile" in extras
    result: list[tuple[str, str]] = []
    change = _change_folder(folder)
    if change:
        result.append(("folder", change))
    if language is not None:
        backend = _backend(language, addons, slug)
        if "install" in backend:
            result.append(("install", backend["install"]))
        if postgres:
            windows = sys.platform == "win32"
            result.append(("env_file", ENV_FILE_WINDOWS if windows else ENV_FILE))
            # With a Dockerfile, compose.yaml also builds and starts the app.
            start_id = "compose_up" if dockerfile else "db_start"
            result.append((start_id, "docker compose up -d"))
            if not windows:
                result.append(("env_load", ENV_LOAD))
        result += [(key, backend[key]) for key in ("start", "test", "lint")]
        if postgres:
            result.append(("compose_down", "docker compose down"))
    if "precommit" in extras:
        command = (
            hooks.PYTHON_ENABLE_COMMAND
            if language == "python"
            else hooks.ENABLE_COMMAND
        )
        result.append(("hooks", command))
    if dockerfile and not postgres:
        result.append(("docker_build", f"docker build -t {slug} ."))
    if "frontend" in ecosystems:
        prefix = ""
        if language is not None:
            prefix = "frontend_"
            result.append(("frontend_folder", f"cd {FRONTEND_FOLDER}"))
        start = ("start", "npm run dev")
        if "desktop" in ecosystems:
            start = ("window", "npm run tauri dev")
        for key, command in (
            ("install", "npm install"),
            start,
            ("test", "npm test"),
            ("lint", "npm run lint"),
        ):
            result.append((prefix + key, command))
    return [{"id": key, "command": command} for key, command in result]


def for_entry(folder: Path, manifest: dict[str, Any] | None, info: Any) -> list:
    """The commands for a list entry; none where the manifest cannot be used."""
    if manifest is None or info is None:
        return []
    return commands(
        folder,
        manifest["options"]["project_name"],
        info["ecosystems"],
        info["addons"],
        info["extras"],
    )
