"""How each backend language names, adds and looks up packages (contract 1.11).

The catalog ids of Python are the PyPI names. The ids of the other languages carry a
prefix (`npm:`, `crate:`, `go:`, `java:`, `kotlin:`), so one id never means two packages. Pure functions.
"""

from __future__ import annotations

import re

ID_PREFIX = {
    "python": "",
    "node": "npm:",
    "rust": "crate:",
    "go": "go:",
    "java": "java:",
    "kotlin": "kotlin:",
}

_VERSION = r"[0-9][0-9A-Za-z.\-+]*"
# group:artifact, optionally with :version (Maven Central).
_MAVEN = (
    r"^[A-Za-z][A-Za-z0-9_\-]*(\.[A-Za-z0-9_\-]+)*:[A-Za-z0-9][A-Za-z0-9_.\-]*"
    rf"(:{_VERSION})?$"
)
# Every pattern starts with a letter, digit or `@`, so a name is never read as an option.
EXTRA_PATTERNS = {
    "python": r"^[A-Za-z0-9][A-Za-z0-9._\-\[\],<>=!~]*$",
    "node": rf"^(@[a-z0-9~][a-z0-9._~\-]*/)?[a-z0-9~][a-z0-9._~\-]*(@[\^~]?{_VERSION})?$",
    "rust": rf"^[A-Za-z][A-Za-z0-9_\-]{{0,63}}(@[\^~=]?{_VERSION})?$",
    "go": rf"^[a-z0-9][a-z0-9.\-]*\.[a-z]{{2,}}(/[A-Za-z0-9._~\-]+)+(@v{_VERSION})?$",
    "java": _MAVEN,
    "kotlin": _MAVEN,
}


def belongs(catalog_id: str, language: str) -> bool:
    """Is this catalog id one of the given language?"""
    prefix = ID_PREFIX[language]
    return catalog_id.startswith(prefix) if prefix else ":" not in catalog_id


def base_name(language: str, requirement: str) -> str:
    """The package name without version or extras, in the form used for comparing."""
    if language == "python":
        name = re.split(r"[\[<>=!~]", requirement, maxsplit=1)[0]
        return name.lower().replace("_", "-")
    if language in ("java", "kotlin"):
        return ":".join(requirement.split(":")[:2])
    cut = requirement.rfind("@")
    name = requirement[:cut] if cut > 0 else requirement
    if language == "go":
        return name  # module paths keep their case
    return name.lower().replace("_", "-") if language == "rust" else name.lower()


def valid_extra(language: str, requirement: str) -> bool:
    if "://" in requirement or requirement.startswith("git+") or ".." in requirement:
        return False
    if language == "python" and "--" in requirement:
        return False
    return re.fullmatch(EXTRA_PATTERNS[language], requirement) is not None


def types_package(name: str) -> str:
    """The DefinitelyTyped package that would hold the types of an npm package."""
    if name.startswith("@"):
        scope, _, rest = name[1:].partition("/")
        return f"@types/{scope}__{rest}"
    return f"@types/{name}"
