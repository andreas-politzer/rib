"""Every project can have a license, with or without a repository (contract 1)."""

from pathlib import Path

import pytest

from rib.draft import validate_draft
from rib.errors import RibError

ROOT = Path(__file__).resolve().parents[1]


def github_of(github):
    draft = {"ecosystems": ["python"], "project_name": "demo", "github": github}
    return validate_draft(draft, catalog_ids=[])["github"]


def test_the_license_stays_without_a_repository():
    assert github_of({"license": "MIT"}) == {"create": False, "license": "MIT"}
    assert github_of({}) == {"create": False}


def test_an_unknown_license_is_refused_without_a_repository_too():
    with pytest.raises(RibError):
        github_of({"license": "WTFPL"})


@pytest.mark.parametrize(
    "license_id, first_words",
    [("Apache-2.0", "Apache License"), ("GPL-3.0", "GNU GENERAL PUBLIC LICENSE")],
)
def test_bundled_texts_are_there(license_id, first_words):
    text = (ROOT / "src" / "rib" / "licenses" / f"{license_id}.txt").read_text("utf-8")
    assert first_words in text[:200]
    assert len(text) > 10_000


def test_the_installed_app_gets_the_license_texts():
    script = (ROOT / "packaging" / "build_engine.sh").read_text("utf-8")
    assert "rib/licenses" in script
