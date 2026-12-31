"""Java and Kotlin projects must pass their format check on Windows too."""

from __future__ import annotations

from pathlib import Path

import pytest

TEMPLATES = Path(__file__).parents[1] / "src" / "rib" / "template_backend"


@pytest.mark.parametrize("language", ["java", "kotlin"])
def test_line_endings_are_lf_for_the_format_check(language):
    """Spotless asks .gitattributes; without a rule Windows expects CRLF."""
    text = (TEMPLATES / language / "project" / ".gitattributes").read_text(
        encoding="utf-8"
    )
    rules = [line for line in text.splitlines() if line and not line.startswith("#")]
    assert rules[0] == "* text=auto eol=lf"
    assert "*.bat text eol=crlf" in rules
