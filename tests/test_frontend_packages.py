"""Packages of the frontend part (contract 1.12)."""

import pytest
from helpers import open_draft, result_of, run

from rib import catalog
from rib.check import _frontend_packages_item
from rib.draft import FRONTEND_PACKAGES, validate_draft
from rib.errors import RibError
from rib.runner import _files_with_chosen_packages


def draft(ecosystems=("frontend",), **fields):
    return validate_draft(
        {"project_name": "Mein Tool", "ecosystems": list(ecosystems), **fields}
    )


def test_the_table_and_the_catalog_say_the_same():
    listed = {
        entry["id"]: tuple(entry["frameworks"])
        for entry in catalog.catalog_entries(list(catalog.catalog_kinds()))
        if entry["ecosystem"] == "frontend"
    }
    assert listed == FRONTEND_PACKAGES


@pytest.mark.parametrize(
    "fields",
    [
        {"frontend_catalog_packages": ["web:pinia"]},  # a Vue package in React
        {"frontend_catalog_packages": ["web:zod", "web:zod"]},
        {"frontend_extra_packages": ["https://example.com/x.tgz"]},
        {"frontend_extra_packages": ["left-pad", "left-pad"]},
        {"catalog_packages": ["web:zod"]},
    ],
)
def test_what_is_refused(fields):
    with pytest.raises(RibError):
        draft(**fields)


def test_without_a_frontend_there_are_none():
    with pytest.raises(RibError) as error:
        draft(["go"], frontend_catalog_packages=["web:zod"])
    assert error.value.details["reason_key"] == "draft.option_needs_frontend"


def test_they_are_installed_in_the_frontend_folder(engine, env, tools, root):
    env.catalog.update({"web:zod": "runtime", "web:lucide-react": "runtime"})
    engine.store.catalog_ids = set(env.catalog)
    draft_id = open_draft(
        engine,
        ecosystems=["go", "frontend"],
        catalog_packages=[],
        frontend_catalog_packages=["web:zod", "web:lucide-react"],
    )
    result = result_of(run(engine, "generate", draft_id, root))
    assert result["ok"] is True, result
    installs = [argv[2:] for argv in tools.ran("npm", "install") if len(argv) > 2]
    assert ("zod", "lucide-react") in [tuple(item) for item in installs]


def test_an_update_leaves_the_package_file_alone():
    chosen = draft(["go", "frontend"], frontend_catalog_packages=["web:zod"])
    assert _files_with_chosen_packages(chosen) == {"frontend/package.json"}


@pytest.mark.parametrize(
    "framework, peers, key",
    [
        ("react", ("vue",), "packages.wrong_framework"),
        ("vue", ("vue",), "packages.count_one_extra"),
        ("react", (), "packages.count_one_extra"),
        ("svelte", ("react", "svelte"), "packages.count_one_extra"),
    ],
)
def test_a_package_for_another_framework_is_pointed_out(framework, peers, key):
    class Env:
        def missing_package(self, language, requirements):
            return None

        def peer_frameworks(self, requirement):
            return peers

    chosen = {
        "frontend_catalog_packages": [],
        "frontend_extra_packages": ["pinia@^3"],
        "template_options": {"frontend_framework": framework},
    }
    item = _frontend_packages_item(chosen, Env())
    assert (item["key"], item["status"]) == (key, "warning")
    if key == "packages.wrong_framework":
        assert item["params"] == {"packages": "pinia (Vue)", "framework": "React"}
