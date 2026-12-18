"""File names must work on Windows too, or the repository cannot even be cloned there."""

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
INVALID = re.compile(r'[<>:"|?*\x00-\x1f]')
RESERVED = {
    "con",
    "prn",
    "aux",
    "nul",
    *(f"com{i}" for i in range(1, 10)),
    *(f"lpt{i}" for i in range(1, 10)),
}
FOLDERS = ("src", "tests", "docs", "packaging", "examples", ".github")


def tracked_looking_files():
    for folder in FOLDERS:
        for path in (ROOT / folder).rglob("*"):
            if "__pycache__" in path.parts or ".pytest_cache" in path.parts:
                continue
            yield path


def test_no_file_name_has_a_character_that_windows_forbids():
    bad = [
        str(path.relative_to(ROOT))
        for path in tracked_looking_files()
        if INVALID.search(path.name)
    ]
    assert bad == []


def test_no_file_name_is_a_reserved_windows_name_or_ends_with_a_dot_or_space():
    bad = [
        str(path.relative_to(ROOT))
        for path in tracked_looking_files()
        if path.name.split(".")[0].lower() in RESERVED or path.name.endswith((" ", "."))
    ]
    assert bad == []
