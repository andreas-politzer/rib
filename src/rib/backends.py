"""The backend languages a project can have (docs/contract.md, section 1).

A project has at most one of them. A new language is one entry here, its texts in
`catalog.json` and, apart from Python, a folder under `template_backend/`.
"""

from __future__ import annotations

import sys
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path

# The driver of the Postgres option, where the package manager adds it (Node and Rust
# name theirs in the template).
PYTHON_POSTGRES = "psycopg[binary]"
GO_POSTGRES = "github.com/jackc/pgx/v5@v5.13.0"
# The driver of the SQLite option in Go; the other languages bring it along or name it
# in their template.
GO_SQLITE = "modernc.org/sqlite@v1.64.0"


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

GO = Backend(
    id="go",
    addons=("nethttp",),
    api_addon="nethttp",
    template="go",
    checks=(
        ("go fmt", ("gofmt", "-d", ".")),
        ("go vet", ("go", "vet", "./...")),
        ("go test", ("go", "test", "./...")),
    ),
    manifest_schema=2,
)

JAVA = Backend(
    id="java",
    addons=("javalin",),
    api_addon="javalin",
    template="java",
    checks=(("gradle check", ("gradlew", "check", "--console=plain")),),
    manifest_schema=3,
)

KOTLIN = Backend(
    id="kotlin",
    addons=("ktor",),
    api_addon="ktor",
    template="kotlin",
    checks=(("gradle check", ("gradlew", "check", "--console=plain")),),
    manifest_schema=3,
)

BACKENDS: dict[str, Backend] = {
    entry.id: entry for entry in (PYTHON, NODE, RUST, GO, JAVA, KOTLIN)
}

# The backends that run on the Java platform and are built with Gradle.
JVM = ("java", "kotlin")

# Folders next to a Go backend whose Go files are not the project's.
_NOT_GO_FOLDERS = frozenset({"frontend", "node_modules", "vendor"})


def expand_check(argv: Sequence[str], folder: Path) -> list[str]:
    """`gofmt` walks every folder it is given, also the frontend's packages. So "."
    becomes the Go files and folders of the backend, read when the check starts.
    `gradlew` is the project's own Gradle starter, run through `sh` so that it needs
    no executable bit, or as `gradlew.bat` on Windows."""
    command = list(argv)
    if command[:1] == ["gradlew"]:
        if sys.platform == "win32":
            return [str(folder / "gradlew.bat"), *command[1:]]
        return ["sh", "gradlew", *command[1:]]
    if command[-2:] != ["-d", "."] or Path(command[0]).stem != "gofmt":
        return command
    targets = sorted(
        entry.name
        for entry in folder.iterdir()
        if not entry.name.startswith(".")
        and (
            entry.suffix == ".go"
            or (entry.is_dir() and entry.name not in _NOT_GO_FOLDERS)
        )
    )
    return [*command[:-1], *targets] if targets else command


def backend_of(ecosystems: Sequence[str]) -> Backend | None:
    """The backend language of these parts, or None (a frontend on its own)."""
    return next((BACKENDS[name] for name in ecosystems if name in BACKENDS), None)


def addon_backend(addon: str) -> Backend:
    """The language an add-on belongs to."""
    return next(entry for entry in BACKENDS.values() if addon in entry.addons)
