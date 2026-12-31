"""A license file for a project that has none (docs/contract.md, 5.18.2)."""

from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path

from jinja2 import Template

from .draft import LICENSES
from .render import BUNDLED_LICENSES, LICENSE_DIR

CHOICES = tuple(name for name in LICENSES if name != "none")
# What `pyproject.toml` calls them.
_SPDX = {"MIT": "MIT", "Apache-2.0": "Apache-2.0", "GPL-3.0": "GPL-3.0-only"}
_FILE_NAMES = ("license", "licence", "copying", "unlicense")


def has_license_file(folder: Path) -> bool:
    try:
        return any(
            entry.name.lower().startswith(_FILE_NAMES) for entry in folder.iterdir()
        )
    except OSError:
        return False


def license_text(template_dir: Path, license_id: str, holder: str) -> str:
    if license_id in BUNDLED_LICENSES:
        return (LICENSE_DIR / f"{license_id}.txt").read_text("utf-8")
    name = "{% if license == 'MIT' %}LICENSE{% endif %}.jinja"
    source = (template_dir / "project" / name).read_text("utf-8")
    return Template(source, keep_trailing_newline=True).render(
        year=datetime.now(UTC).year, copyright_holder=holder
    )


def with_license_line(pyproject: str, license_id: str) -> str | None:
    """`pyproject.toml` with the license under `[project]`, or None if the file has a
    license already or no single `[project]` table: then it stays as it is."""
    newline = "\r\n" if "\r\n" in pyproject else "\n"
    rows = pyproject.split(newline)
    heads = [i for i, row in enumerate(rows) if row.strip() == "[project]"]
    if len(heads) != 1:
        return None
    end = next(
        (i for i in range(heads[0] + 1, len(rows)) if rows[i].startswith("[")),
        len(rows),
    )
    table = rows[heads[0] + 1 : end]
    if any(row.split("=")[0].strip() == "license" for row in table):
        return None
    at = end
    while at > heads[0] + 1 and not rows[at - 1].strip():
        at -= 1
    rows.insert(at, f'license = "{_SPDX[license_id]}"')
    return newline.join(rows)
