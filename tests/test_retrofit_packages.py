"""Single packages for an existing project (docs/contract.md, 5.19), with real git."""

from pathlib import Path

import pytest
from test_refit import manifest_of
from test_refit_add import committed_project, git
from test_retrofit import preview, retrofit, tools  # noqa: F401 - the fixture

from rib import addpackages, catalog
from rib.draft import FRONTEND_PACKAGES
from rib.projects import project_draft


def calls(tools, program):  # noqa: F811
    return [tuple(c[1:]) for c in tools.commands if Path(c[0]).stem.lower() == program]


def test_a_python_project_gets_packages_and_nothing_else(engine, root, tools):  # noqa: F811
    project = committed_project(root)
    changes = {
        "catalog_packages": ["requests", "ipykernel"],
        "extra_packages": ["arrow"],
    }

    seen = preview(engine, project, changes)
    assert seen["blocked"] is None, seen
    assert seen["installs"] == [
        {"tool": "uv", "packages": ["requests", "ipykernel", "arrow"]}
    ]
    assert seen["would_add"] == seen["would_replace"] == seen["would_merge"] == []

    result = retrofit(engine, project, changes)[-1]

    assert result["ok"] is True, result
    added = calls(tools, "uv")
    assert ("add", "--dev", "ipykernel") in added
    assert ("add", "requests", "arrow") in added
    options = manifest_of(project)["options"]
    assert options["catalog_packages"][-2:] == ["requests", "ipykernel"]
    assert options["extra_packages"] == ["arrow"]


def test_what_the_project_declares_is_shown_and_refused(engine, root, tools):  # noqa: F811
    project = committed_project(root)
    path = project / "pyproject.toml"
    path.write_text(
        path.read_text("utf-8").replace(
            "dependencies = []", 'dependencies = ["requests>=2"]'
        ),
        "utf-8",
    )

    git(project, "commit", "-q", "-am", "requests")

    assert preview(engine, project, None)["present_packages"]["backend"] == ["requests"]
    seen = preview(engine, project, {"catalog_packages": ["requests"]})
    assert seen["blocked"] == "already_enabled", seen
    result = retrofit(engine, project, {"extra_packages": ["Requests"]})[-1]
    assert result["type"] == "error"
    assert result["details"]["reason"] == "already_enabled"
    assert not calls(tools, "uv")


@pytest.mark.parametrize(
    "changes",
    [
        {"catalog_packages": ["npm:zod"]},
        {"extra_packages": ["--index-url=x"]},
        {"extra_packages": ["https://example.invalid/a.whl"]},
        {"catalog_packages": ["requests"], "extra_packages": ["requests==1"]},
        {"catalog_packages": ["requests", "requests"]},
        {"extra_packages": "rich"},
    ],
)
def test_bad_package_choices_are_invalid(engine, root, tools, changes):  # noqa: F811
    reply = preview(engine, committed_project(root), changes)
    assert reply["type"] == "error"
    assert reply["code"] == "invalid_request"


def test_packages_are_only_for_parts_the_project_has(engine, root, tools):  # noqa: F811
    project = committed_project(root)
    reply = preview(
        engine,
        project,
        {"ecosystems": ["frontend"], "frontend_extra_packages": ["nanoid"]},
    )
    assert reply["type"] == "error"
    assert reply["details"]["reason"] == "addon_needs_frontend"


def test_an_unknown_name_blocks_the_preview(engine, root, tools, env):  # noqa: F811
    env.missing_package = lambda language, names: names[0]
    project = committed_project(root, ecosystems=("go",))
    seen = preview(engine, project, {"extra_packages": ["example.com/no/thing"]})
    assert seen["blocked"] == "package_not_found", seen
    assert seen["blocked_details"]["packages"] == ["example.com/no/thing"]


@pytest.mark.parametrize(
    "ecosystem,package,tool,expected",
    [
        ("node", "npm:zod", "npm", ("install", "zod")),
        ("rust", "crate:serde", "cargo", ("add", "serde", "--features", "derive")),
        ("go", "go:uuid", "go", ("get", "github.com/google/uuid")),
    ],
)
def test_each_language_uses_its_own_program(
    engine,
    root,
    tools,  # noqa: F811
    ecosystem,
    package,
    tool,
    expected,
):
    project = committed_project(root, ecosystems=(ecosystem,))
    result = retrofit(engine, project, {"catalog_packages": [package]})[-1]
    assert result["ok"] is True, result
    assert expected in calls(tools, tool), tools.commands


@pytest.mark.parametrize("language", ["java", "kotlin"])
def test_jvm_packages_go_into_the_build_file(engine, root, tools, language):  # noqa: F811
    project = committed_project(root, ecosystems=(language,))
    build = project / "build.gradle.kts"
    requirement = "com.google.code.gson:gson"

    seen = preview(engine, project, {"extra_packages": [requirement]})
    assert seen["would_merge"] == ["build.gradle.kts"], seen
    result = retrofit(engine, project, {"extra_packages": [requirement]})[-1]

    assert result["ok"] is True, result
    assert f'implementation("{requirement}:9.9")' in build.read_text("utf-8")
    assert requirement in addpackages.declared(language, project)
    assert result["installed"] == ["gradle"]


def test_a_failed_install_takes_the_run_back(engine, root, tools):  # noqa: F811
    project = committed_project(root)
    tools.fail = {("uv", "add"): (1, ["no solution"])}

    result = retrofit(engine, project, {"extra_packages": ["arrow"]})[-1]

    assert result["type"] == "error"
    assert result["details"]["rolled_back"] is True
    assert "arrow" not in (project / ".rib/manifest.json").read_text("utf-8")


def test_frontend_packages_go_into_the_frontend_folder(engine, root, tools):  # noqa: F811
    project = committed_project(root, ecosystems=("python", "frontend"))
    changes = {"frontend_extra_packages": ["nanoid"]}
    seen = preview(engine, project, changes)
    assert seen["installs"] == [
        {"tool": "npm", "folder": "frontend", "packages": ["nanoid"]}
    ]
    assert retrofit(engine, project, changes)[-1]["ok"] is True
    assert ("install", "nanoid") in calls(tools, "npm")


def test_declared_reads_every_kind_of_project_file(tmp_path):
    (tmp_path / "go.mod").write_text(
        "module x\n\nrequire github.com/a/b v1.0.0\n\nrequire (\n"
        "\tgithub.com/c/d v1.2.0 // indirect\n)\n",
        "utf-8",
    )
    assert addpackages.declared("go", tmp_path) == {
        "github.com/a/b",
        "github.com/c/d",
    }
    (tmp_path / "Cargo.toml").write_text(
        '[dependencies]\nrenamed = { package = "serde_json", version = "1" }\n'
        '[dev-dependencies]\ntokio = "1"\n',
        "utf-8",
    )
    assert addpackages.declared("rust", tmp_path) == {"serde-json", "tokio"}
    assert addpackages.declared("node", tmp_path) == set()


def test_the_manifest_stays_readable_after_many_own_packages(engine, root, tools):  # noqa: F811
    project = committed_project(root)
    first = [f"first-{n}" for n in range(20)]
    assert retrofit(engine, project, {"extra_packages": first})[-1]["ok"] is True
    git(project, "add", "-A")
    git(project, "commit", "-q", "-m", "first")
    git(project, "switch", "-q", "main")
    git(project, "merge", "-q", "rib-refit")

    again = preview(engine, project, {"extra_packages": ["second", "first-19==1"]})

    assert again["ok"] is True, again
    assert retrofit(engine, project, {"extra_packages": ["second"]})[-1]["ok"] is True
    kept = manifest_of(project)["options"]["extra_packages"]
    assert len(kept) == 20 and kept[-1] == "second"
    assert preview(engine, project, {"options": ["ci"]})["ok"] is True


def test_more_own_packages_than_a_new_project_allows_are_invalid(engine, root, tools):  # noqa: F811
    project = committed_project(root)
    reply = preview(engine, project, {"extra_packages": [f"p{n}" for n in range(21)]})
    assert reply["code"] == "invalid_request"


@pytest.mark.parametrize("ecosystems", [("frontend",), ("python", "frontend")])
@pytest.mark.parametrize("framework", ["react", "vue", "svelte"])
def test_every_frontend_catalog_package_can_be_added(
    engine,
    root,
    tools,  # noqa: F811
    framework,
    ecosystems,
):
    project = committed_project(
        root, ecosystems=ecosystems, options={"frontend_framework": framework}
    )
    chosen = [
        entry["id"]
        for entry in catalog.catalog_of("frontend")
        if framework in FRONTEND_PACKAGES[entry["id"]]
    ]
    assert chosen

    reply = preview(engine, project, {"frontend_catalog_packages": chosen})

    assert reply["ok"] is True, reply
    assert reply["blocked"] is None, reply
    assert retrofit(engine, project, {"frontend_catalog_packages": chosen})[-1]["ok"]
    # The project is read again with these packages in its manifest.
    read = project_draft(manifest_of(project), project)
    assert read["draft"]["frontend_catalog_packages"] == chosen
    assert read["dropped"] == []
