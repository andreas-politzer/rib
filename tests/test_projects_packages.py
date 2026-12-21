"""Packages from `pyproject.toml` and taking a project off the list (docs/contract.md,
section 5.10)."""

import json

import pytest
from test_projects import call, listed, make_project, restart_draft, state_of


def with_options(folder, **options):
    path = folder / ".rib" / "manifest.json"
    data = json.loads(path.read_text("utf-8"))
    data["options"].update(options)
    path.write_text(json.dumps(data), "utf-8")


def write_pyproject(folder, dependencies=None, dev=None, extra=""):
    lines = ["[project]", 'name = "probe"', 'version = "0.1.0"']
    if dependencies is not None:
        lines.append("dependencies = " + json.dumps(dependencies))
    if dev is not None:
        lines += ["", "[dependency-groups]", "dev = " + json.dumps(dev)]
    (folder / "pyproject.toml").write_text("\n".join(lines) + extra + "\n", "utf-8")


@pytest.fixture
def project(root):
    return make_project(root / "probe", "Probe")


def draft_of(engine, folder):
    reply = restart_draft(engine, folder)
    assert reply["ok"] is True, reply
    return reply["draft"], reply["dropped"]


# --- the packages come from the file ---------------------------------------------------


def test_catalog_packages_come_from_the_file_not_from_the_manifest(engine, project):
    with_options(project, catalog_packages=["pandas", "numpy"])
    write_pyproject(project, ["pandas>=2.0", "requests"])
    draft, dropped = draft_of(engine, project)
    assert draft["catalog_packages"] == ["pandas", "requests"]
    assert draft["extra_packages"] == []
    assert dropped == []


def test_a_dev_package_of_the_catalog_is_found_in_the_dev_group(engine, project):
    with_options(project, catalog_packages=["ipykernel"])
    write_pyproject(project, [], dev=["ipykernel>=6", "pytest", "ruff"])
    draft, _ = draft_of(engine, project)
    assert draft["catalog_packages"] == ["ipykernel"]
    assert draft["extra_packages"] == []  # the dev group never makes extra packages


def test_other_packages_become_extras_with_their_version(engine, project):
    write_pyproject(project, ["rich>=13", "pandas"])
    draft, dropped = draft_of(engine, project)
    assert draft["extra_packages"] == ["rich>=13"]
    assert draft["catalog_packages"] == ["pandas"]
    assert dropped == []


def test_names_are_compared_the_way_pip_does(engine, project):
    write_pyproject(project, ["Scikit_Learn>=1", "python.dotenv"])
    draft, _ = draft_of(engine, project)
    assert draft["catalog_packages"] == ["scikit-learn", "python-dotenv"]
    assert draft["extra_packages"] == []


@pytest.mark.parametrize(
    "item",
    [
        "tool @ https://example.org/tool.zip",
        "git+https://example.org/tool.git",
        "pandas; sys_platform == 'win32'",
        "./local/path",
    ],
)
def test_what_cannot_be_taken_over_is_listed_in_dropped(engine, project, item):
    write_pyproject(project, ["rich", item])
    draft, dropped = draft_of(engine, project)
    assert draft["extra_packages"] == ["rich"]
    assert dropped == [{"field": "extra_packages", "value": item}]


def test_a_package_listed_twice_is_taken_once(engine, project):
    write_pyproject(project, ["rich>=13", "rich<14"])
    draft, dropped = draft_of(engine, project)
    assert draft["extra_packages"] == ["rich>=13"]
    assert dropped == [{"field": "extra_packages", "value": "rich<14"}]


def test_more_than_twenty_extras_put_the_rest_into_dropped(engine, project):
    names = [f"pkg{number:02d}" for number in range(23)]
    write_pyproject(project, names)
    draft, dropped = draft_of(engine, project)
    assert draft["extra_packages"] == names[:20]
    assert [item["value"] for item in dropped] == names[20:]


def test_packages_an_addon_brings_on_its_own_are_skipped(engine, project):
    with_options(
        project,
        template_options={"addons": ["api"]},
        catalog_packages=["pandas"],
    )
    write_pyproject(project, ["fastapi", "uvicorn", "httpx2", "pandas", "rich"])
    draft, _ = draft_of(engine, project)
    assert draft["catalog_packages"] == ["pandas"]
    assert draft["extra_packages"] == ["rich"]
    assert draft["template_options"]["addons"] == ["api"]


def test_an_addon_package_the_manifest_chose_as_well_stays(engine, project):
    with_options(
        project,
        template_options={"addons": ["api"]},
        catalog_packages=["fastapi"],
    )
    write_pyproject(project, ["fastapi", "uvicorn"])
    draft, _ = draft_of(engine, project)
    assert draft["catalog_packages"] == ["fastapi"]


def test_the_same_package_without_the_addon_is_a_normal_one(engine, project):
    write_pyproject(project, ["fastapi"])
    draft, _ = draft_of(engine, project)
    assert draft["catalog_packages"] == ["fastapi"]


# --- when the file is no help -----------------------------------------------------------


@pytest.mark.parametrize(
    "text",
    [None, "not = [toml", "[tool.x]\nvalue = 1\n", "[project]\ndependencies = 3\n"],
)
def test_without_a_usable_file_the_manifest_decides(engine, project, text):
    with_options(project, catalog_packages=["pandas"], extra_packages=["rich>=13"])
    if text is not None:
        (project / "pyproject.toml").write_text(text, "utf-8")
    draft, dropped = draft_of(engine, project)
    assert draft["catalog_packages"] == ["pandas"]
    assert draft["extra_packages"] == ["rich>=13"]
    assert dropped == []


def test_a_linked_pyproject_is_not_read(engine, project, tmp_path):
    with_options(project, catalog_packages=["pandas"])
    outside = tmp_path / "outside.toml"
    outside.write_text('[project]\nname = "x"\ndependencies = ["requests"]\n', "utf-8")
    (project / "pyproject.toml").symlink_to(outside)
    draft, _ = draft_of(engine, project)
    assert draft["catalog_packages"] == ["pandas"]


def test_a_too_big_pyproject_is_not_read(engine, project):
    with_options(project, catalog_packages=["pandas"])
    write_pyproject(project, ["requests"], extra="\n# " + "x" * 1_100_000)
    draft, _ = draft_of(engine, project)
    assert draft["catalog_packages"] == ["pandas"]


def test_the_comparison_with_the_template_does_not_read_the_file(engine, project):
    """`project_template_diff` renders from the manifest; the file is no part of it."""
    from rib.projects import project_draft

    with_options(project, catalog_packages=["pandas"])
    write_pyproject(project, ["requests"])
    manifest = json.loads((project / ".rib" / "manifest.json").read_text("utf-8"))
    assert project_draft(manifest)["draft"]["catalog_packages"] == ["pandas"]


# --- removable and remove_project ---------------------------------------------------------


def entry(engine, folder):
    (found,) = [p for p in listed(engine) if p["path"] == str(folder.resolve())]
    return found


def test_a_folder_the_search_finds_cannot_be_removed(engine, root):
    found = make_project(root / "inside", "Inside")
    assert entry(engine, found)["removable"] is False
    reply = call(engine, "remove_project", path=str(found.resolve()))
    assert reply["code"] == "not_removable"
    assert reply["details"] == {"path": str(found.resolve())}
    assert [p["name"] for p in listed(engine)] == ["inside"]


def test_an_added_folder_is_removed_and_stays_on_disk(engine, root, tmp_path):
    outside = make_project(tmp_path / "other" / "proj", "Outside")
    call(engine, "add_project", path=str(outside))
    assert entry(engine, outside)["removable"] is True
    reply = call(engine, "remove_project", path=str(outside.resolve()))
    assert reply == {**reply, "ok": True, "removed": True}
    assert listed(engine) == []
    assert state_of(engine).get("added_projects", []) == []
    assert (outside / ".rib" / "manifest.json").exists()


def test_a_remembered_folder_is_removed_too(engine, root, tmp_path):
    outside = make_project(tmp_path / "made" / "proj", "Made")
    from rib.projects import remember_created

    remember_created(engine.state_path, outside)
    assert entry(engine, outside)["source"] == "remembered"
    assert entry(engine, outside)["removable"] is True
    assert call(engine, "remove_project", path=str(outside.resolve()))["removed"]
    assert listed(engine) == []


def test_removing_a_hidden_project_clears_the_hidden_list_as_well(
    engine, root, tmp_path
):
    outside = make_project(tmp_path / "other" / "proj", "Outside")
    call(engine, "add_project", path=str(outside))
    call(engine, "hide_project", path=str(outside.resolve()), hidden=True)
    assert call(engine, "remove_project", path=str(outside.resolve()))["removed"]
    state = state_of(engine)
    assert state.get("hidden_projects", []) == []
    call(engine, "add_project", path=str(outside))
    assert entry(engine, outside)["hidden"] is False


def test_only_the_chosen_project_leaves_the_lists(engine, root, tmp_path):
    first = make_project(tmp_path / "a" / "one", "One")
    second = make_project(tmp_path / "b" / "two", "Two")
    for folder in (first, second):
        call(engine, "add_project", path=str(folder))
    call(engine, "remove_project", path=str(first.resolve()))
    assert [p["name"] for p in listed(engine)] == ["two"]
    assert state_of(engine)["added_projects"] == [str(second.resolve())]


def test_a_path_that_is_not_in_the_list_is_not_found(engine, root, tmp_path):
    reply = call(engine, "remove_project", path=str(tmp_path / "nowhere"))
    assert reply["code"] == "project_not_found"
    assert call(engine, "remove_project")["code"] == "invalid_request"
    assert call(engine, "remove_project", path=3)["code"] == "invalid_request"
