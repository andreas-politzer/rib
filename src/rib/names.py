"""Derive folder, package and repository names from a project name.

Rule: docs/contract.md, section 4. Pure functions, no side effects.
"""

from __future__ import annotations

import keyword
import re
import sys
from dataclasses import asdict, dataclass

from .errors import RibError

MIN_SLUG_LENGTH = 2
MAX_SLUG_LENGTH = 50

# Names that must never become a package name, on top of the standard library.
EXTRA_RESERVED = frozenset({"test", "tests", "src", "pip", "setuptools", "wheel"})
RESERVED_PACKAGE_NAMES = frozenset(sys.stdlib_module_names) | EXTRA_RESERVED

_UMLAUTS = str.maketrans({"ä": "ae", "ö": "oe", "ü": "ue", "ß": "ss"})
_NOT_ALNUM = re.compile(r"[^a-z0-9]+")


@dataclass(frozen=True)
class Names:
    slug: str
    folder: str
    package: str
    repo: str

    def to_dict(self) -> dict[str, str]:
        return asdict(self)


def derive_slug(project_name: str) -> str:
    """Return the slug for a project name or raise `invalid_name`."""
    if not isinstance(project_name, str):
        raise RibError("invalid_name", "project name must be text")
    text = project_name.lower().translate(_UMLAUTS)
    slug = _NOT_ALNUM.sub("-", text).strip("-")
    if not MIN_SLUG_LENGTH <= len(slug) <= MAX_SLUG_LENGTH:
        raise RibError(
            "invalid_name",
            f"name must give {MIN_SLUG_LENGTH} to {MAX_SLUG_LENGTH} characters, got {len(slug)}",
            {"slug": slug},
        )
    if slug[0].isdigit():
        raise RibError("invalid_name", "name must start with a letter", {"slug": slug})
    return slug


def derive_names(project_name: str) -> Names:
    """Return all derived names or raise `invalid_name` / `reserved_name`."""
    slug = derive_slug(project_name)
    package = slug.replace("-", "_")
    if package in RESERVED_PACKAGE_NAMES or keyword.iskeyword(package):
        raise RibError(
            "reserved_name",
            f"'{package}' is a reserved package name",
            {"package": package},
        )
    return Names(slug=slug, folder=slug, package=package, repo=slug)


# Words that cannot be a Rust crate name: the language's keywords plus names that
# Cargo or the standard library already use.
RUST_RESERVED = frozenset(
    {
        "as",
        "async",
        "await",
        "break",
        "const",
        "continue",
        "crate",
        "dyn",
        "else",
        "enum",
        "extern",
        "false",
        "fn",
        "for",
        "if",
        "impl",
        "in",
        "let",
        "loop",
        "match",
        "mod",
        "move",
        "mut",
        "pub",
        "ref",
        "return",
        "self",
        "static",
        "struct",
        "super",
        "trait",
        "true",
        "type",
        "unsafe",
        "use",
        "where",
        "while",
        "abstract",
        "become",
        "box",
        "do",
        "final",
        "macro",
        "override",
        "priv",
        "try",
        "typeof",
        "unsized",
        "virtual",
        "yield",
        "gen",
        "core",
        "std",
        "alloc",
        "test",
        "proc_macro",
        "build",
        "deps",
        "examples",
        "incremental",
        # Not keywords, but Cargo refuses them or they clash with the API program.
        "api",
    }
)
DESKTOP_IDENTIFIER_PREFIX = "com.example"


def crate_name(slug: str) -> str:
    """The Rust crate name for the desktop part: underscores only, never a keyword.
    A slug starts with a letter, so only the reserved words need a prefix."""
    name = slug.replace("-", "_")
    return f"app_{name}" if name in RUST_RESERVED else name


# Names a Go module cannot take: they belong to Go itself or to a folder of the project.
GO_RESERVED = frozenset({"api", "builtin", "cmd", "frontend", "go", "internal", "std"})


def go_module(slug: str) -> str:
    """The module name of a Go backend; it is also the name of the built program."""
    return f"app-{slug}" if slug in GO_RESERVED else slug


def default_desktop_identifier(slug: str) -> str:
    """The app identifier Tauri asks for (reverse domain), derived from the slug."""
    return f"{DESKTOP_IDENTIFIER_PREFIX}.{slug}"


def hub_reference(hub_user: str, slug: str) -> str:
    """`hubname` and `mein-tool` become `hubname/mein-tool:latest`."""
    return f"{hub_user}/{slug}:latest"
