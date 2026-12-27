"""The backend languages a project can have (docs/contract.md, section 1).

A project has at most one of them. A new language is one entry here, its texts in
`catalog.json` and, apart from Python, a folder under `template_backend/`.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass


@dataclass(frozen=True)
class Backend:
    id: str
    addons: tuple[str, ...]  # its add-ons, in the fixed order
    api_addon: str  # the add-on that answers HTTP on the API port
    template: str | None  # folder under `template_backend/`; None: the main template
    checks: tuple[tuple[str, tuple[str, ...]], ...]  # (name, command)
    manifest_schema: int  # the manifest version a project with it needs


PYTHON = Backend(
    id="python",
    addons=("mcp_server", "api"),
    api_addon="api",
    template=None,
    checks=(
        ("pytest", ("uv", "run", "pytest", "-q")),
        ("ruff", ("uv", "run", "ruff", "check", ".")),
        ("ty", ("uv", "run", "ty", "check")),
    ),
    manifest_schema=1,
)

NODE = Backend(
    id="node",
    addons=("hono",),
    api_addon="hono",
    template="node",
    checks=(
        ("node lint", ("npm", "run", "lint")),
        ("node typecheck", ("npm", "run", "typecheck")),
        ("node test", ("npm", "test")),
    ),
    manifest_schema=2,
)

RUST = Backend(
    id="rust",
    addons=("axum",),
    api_addon="axum",
    template="rust",
    checks=(
        ("cargo fmt", ("cargo", "fmt", "--check")),
        ("cargo clippy", ("cargo", "clippy", "--all-targets", "--", "-D", "warnings")),
        ("cargo test", ("cargo", "test")),
    ),
    manifest_schema=2,
)

BACKENDS: dict[str, Backend] = {entry.id: entry for entry in (PYTHON, NODE, RUST)}


def backend_of(ecosystems: Sequence[str]) -> Backend | None:
    """The backend language of these parts, or None (a frontend on its own)."""
    return next((BACKENDS[name] for name in ecosystems if name in BACKENDS), None)


def addon_backend(addon: str) -> Backend:
    """The language an add-on belongs to."""
    return next(entry for entry in BACKENDS.values() if addon in entry.addons)
