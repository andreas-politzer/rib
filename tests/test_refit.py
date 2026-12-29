"""The comparison of a project with the template (docs/contract.md, section 5.7)."""

import hashlib
import json
import os
import shutil
from pathlib import Path

import pytest
from helpers import FakeTools

from rib import draft as draft_module
from rib import manifest as manifest_module
from rib.errors import RibError
from rib.refit import (
    NOT_COMPARED,
    STATES,
    plan_update,
    template_diff,
    update_available,
)
from rib.render import (
    DEFAULT_TEMPLATE_DIR,
    copier_answers,
    create_project_dir,
    derive_names,
)
from rib.system import template_revision

PROBE = ".gitignore"  # a plain file of every project, no option changes it


def call(engine, kind, **fields):
    replies = engine.handle({"v": 1, "id": "r1", "type": kind, **fields})
    assert len(replies) == 1
    return replies[0]


def make_project(
    folder: Path,
    *,
    name="Diff Probe",
    ecosystems=("python",),
    options=None,
    description="",
    folders=(),
    template_dir=DEFAULT_TEMPLATE_DIR,
) -> Path:
    """A project as Rib writes it: rendered from the template, with its manifest."""
    template_options = dict(options or {})
    if "frontend" in ecosystems:
        template_options.setdefault("frontend_framework", "vue")
    validated = draft_module.validate_draft(
        {
            "project_name": name,
            "ecosystems": list(ecosystems),
            "template_options": template_options,
            "github": {"description": description},
            "folders": list(folders),
        }
    )
    answers = copier_answers(
        validated, derive_names(name), uv_build_range=">=0.9.0,<0.10.0", year=2026
    )
    create_project_dir(template_dir, folder, answers, list(folders))
    manifest_module.write_manifest(
        folder,
        manifest_module.build_manifest(
            folder,
            validated,
            template_revision=template_revision(template_dir),
            render={"year": 2026, "uv_build_range": ">=0.9.0,<0.10.0"},
        ),
    )
    return folder


def manifest_of(folder: Path) -> dict:
    return json.loads((folder / ".rib" / "manifest.json").read_text("utf-8"))


def diff(folder: Path, template_dir=DEFAULT_TEMPLATE_DIR) -> dict:
    return template_diff(template_dir, folder, manifest_of(folder))


def states(result: dict) -> dict[str, str]:
    return {item["path"]: item["state"] for item in result["files"]}


@pytest.fixture
def template(tmp_path) -> Path:
    """A copy of the template (and its frontend templates) that a test may change."""
    base = tmp_path / "template-copy"
    shutil.copytree(DEFAULT_TEMPLATE_DIR, base / "template")
    shutil.copytree(
        DEFAULT_TEMPLATE_DIR.with_name("template_frontend"), base / "template_frontend"
    )
    return base / "template"


def snapshot(folder: Path) -> dict[str, tuple[str, float]]:
    return {
        path.relative_to(folder).as_posix(): (
            hashlib.sha256(path.read_bytes()).hexdigest(),
            path.stat().st_mtime,
        )
        for path in sorted(folder.rglob("*"))
        if path.is_file() and not path.is_symlink()
    }


# --- a project as it was made --------------------------------------------------------


def test_a_fresh_python_project_has_no_differences(tmp_path):
    project = make_project(tmp_path / "p")
    result = diff(project)
    assert result["files"] == []
    assert result["counts"]["same"] > 0
    assert all(result["counts"][state] == 0 for state in STATES)
    assert (
        result["template_revision"]["project"] == result["template_revision"]["current"]
    )


def test_a_fresh_project_with_a_frontend_has_no_differences(tmp_path):
    project = make_project(tmp_path / "p", ecosystems=("python", "frontend"))
    result = diff(project)
    assert result["files"] == []
    # package.json is compared like any other file: Rib's install steps leave it alone
    assert "frontend/package.json" in manifest_of(project)["files"]
    assert "frontend/package.json" not in result["not_compared"]


def test_a_frontend_only_project_has_no_differences(tmp_path):
    project = make_project(tmp_path / "p", ecosystems=("frontend",))
    assert diff(project)["files"] == []


def test_the_files_that_cannot_be_compared_are_named_not_reported(tmp_path):
    project = make_project(
        tmp_path / "p",
        description="A short text that the manifest does not keep",
        options={"agents_md": True},
    )
    (project / "pyproject.toml").write_text("[project]\nname = 'changed'\n", "utf-8")
    (project / "README.md").write_text("my own readme\n", "utf-8")
    result = diff(project)
    assert result["files"] == []
    assert {"pyproject.toml", "README.md", "AGENTS.md"} <= set(result["not_compared"])
    assert set(result["not_compared"]) <= NOT_COMPARED


def test_extra_folders_with_their_placeholder_file_are_not_reported(tmp_path):
    project = make_project(tmp_path / "p", folders=["data/raw", "notebooks"])
    assert (project / "data" / "raw" / ".gitkeep").is_file()
    assert diff(project)["files"] == []


def test_windows_line_endings_do_not_count_as_a_change(tmp_path):
    project = make_project(tmp_path / "p")
    text = (project / PROBE).read_bytes().replace(b"\n", b"\r\n")
    (project / PROBE).write_bytes(text)
    assert diff(project)["files"] == []


def test_files_of_your_own_are_not_listed(tmp_path):
    project = make_project(tmp_path / "p")
    (project / "notes.txt").write_text("mine\n", "utf-8")
    (project / "src" / "extra.py").write_text("x = 1\n", "utf-8")
    assert diff(project)["files"] == []


# --- you changed something ----------------------------------------------------------


def test_a_file_you_changed_is_yours(tmp_path):
    project = make_project(tmp_path / "p")
    (project / PROBE).write_text("# mine\n", "utf-8")
    result = diff(project)
    assert states(result) == {PROBE: "yours"}
    assert result["counts"]["yours"] == 1


def test_a_file_you_deleted_is_reported(tmp_path):
    project = make_project(tmp_path / "p")
    (project / PROBE).unlink()
    assert states(diff(project)) == {PROBE: "deleted_by_you"}


def test_a_tracked_file_that_became_a_link_counts_as_deleted_and_is_never_read(
    tmp_path,
):
    project = make_project(tmp_path / "p")
    outside = tmp_path / "outside.txt"
    outside.write_text("secret\n", "utf-8")
    (project / PROBE).unlink()
    try:
        os.symlink(outside, project / PROBE)
    except (OSError, NotImplementedError):
        pytest.skip("symbolic links are not available here")
    assert states(diff(project)) == {PROBE: "deleted_by_you"}


def test_a_link_to_a_folder_outside_does_not_let_the_comparison_read_it(tmp_path):
    project = make_project(tmp_path / "p")
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "x.py").write_text("x\n", "utf-8")
    manifest = manifest_of(project)
    manifest["files"]["linked/x.py"] = hashlib.sha256(b"x\n").hexdigest()
    try:
        os.symlink(outside, project / "linked")
    except (OSError, NotImplementedError):
        pytest.skip("symbolic links are not available here")
    result = template_diff(DEFAULT_TEMPLATE_DIR, project, manifest)
    assert states(result) == {}


# --- the template changed -----------------------------------------------------------


def test_a_changed_template_with_your_file_untouched_is_template_newer(
    tmp_path, template
):
    project = make_project(tmp_path / "p", template_dir=template)
    (template / "project" / ".gitignore.jinja").write_text(
        (template / "project" / ".gitignore.jinja").read_text("utf-8") + "\n.newrule\n",
        "utf-8",
    )
    result = diff(project, template)
    assert states(result) == {PROBE: "template_newer"}
    assert (
        result["template_revision"]["project"] != result["template_revision"]["current"]
    )


def test_both_changed_is_reported_as_both(tmp_path, template):
    project = make_project(tmp_path / "p", template_dir=template)
    (template / "project" / ".gitignore.jinja").write_text("# new\n", "utf-8")
    (project / PROBE).write_text("# mine\n", "utf-8")
    assert states(diff(project, template)) == {PROBE: "both_changed"}


def test_the_same_change_on_both_sides_is_not_a_difference(tmp_path, template):
    project = make_project(tmp_path / "p", template_dir=template)
    (template / "project" / ".gitignore.jinja").write_text("# same\n", "utf-8")
    (project / PROBE).write_text("# same\n", "utf-8")
    assert diff(project, template)["files"] == []


def test_a_file_the_template_added_is_new_in_template(tmp_path, template):
    project = make_project(tmp_path / "p", template_dir=template)
    (template / "project" / "CONTRIBUTING.md").write_text("Welcome\n", "utf-8")
    assert states(diff(project, template)) == {"CONTRIBUTING.md": "new_in_template"}


def test_a_file_of_yours_where_the_template_adds_one_is_both_or_same(
    tmp_path, template
):
    project = make_project(tmp_path / "p", template_dir=template)
    (template / "project" / "CONTRIBUTING.md").write_text("Welcome\n", "utf-8")
    (project / "CONTRIBUTING.md").write_text("Mine\n", "utf-8")
    assert states(diff(project, template)) == {"CONTRIBUTING.md": "both_changed"}
    (project / "CONTRIBUTING.md").write_text("Welcome\n", "utf-8")
    assert diff(project, template)["files"] == []


def test_a_file_the_template_dropped_is_removed_or_yours(tmp_path, template):
    project = make_project(tmp_path / "p", template_dir=template)
    (template / "project" / ".gitignore.jinja").unlink()
    assert states(diff(project, template)) == {PROBE: "removed_in_template"}
    (project / PROBE).write_text("# mine\n", "utf-8")
    assert states(diff(project, template)) == {PROBE: "yours"}


def test_a_dropped_file_that_you_deleted_too_is_not_reported(tmp_path, template):
    project = make_project(tmp_path / "p", template_dir=template)
    (template / "project" / ".gitignore.jinja").unlink()
    (project / PROBE).unlink()
    assert diff(project, template)["files"] == []


def test_the_comparison_never_writes_into_the_project(tmp_path, template):
    project = make_project(tmp_path / "p", ecosystems=("python", "frontend"))
    (project / PROBE).write_text("# mine\n", "utf-8")
    before = snapshot(project)
    names_before = sorted(path.name for path in tmp_path.iterdir())
    diff(project)
    assert snapshot(project) == before
    assert sorted(path.name for path in tmp_path.iterdir()) == names_before


# --- a manifest that cannot be trusted -----------------------------------------------


def test_paths_that_leave_the_project_in_the_manifest_are_ignored(tmp_path):
    project = make_project(tmp_path / "p")
    outside = tmp_path / "outside.txt"
    outside.write_text("secret\n", "utf-8")
    manifest = manifest_of(project)
    digest = hashlib.sha256(b"other\n").hexdigest()
    for bad in (
        "../outside.txt",
        str(outside),
        "/etc/hostname",
        "a/../../outside.txt",
        "a\\b.txt",
        "C:/Windows/win.ini",
        "",
        "a//b",
        "./x",
        "x\0y",
    ):
        manifest["files"][bad] = digest
    manifest["files"]["number"] = 5
    result = template_diff(DEFAULT_TEMPLATE_DIR, project, manifest)
    assert result["files"] == []


def test_a_manifest_without_a_file_list_still_gives_an_answer(tmp_path):
    project = make_project(tmp_path / "p")
    manifest = manifest_of(project)
    manifest["files"] = {}
    result = template_diff(DEFAULT_TEMPLATE_DIR, project, manifest)
    assert set(states(result).values()) <= {"new_in_template"}


# --- when no comparison is possible ---------------------------------------------------


def test_an_option_this_version_no_longer_has_makes_the_comparison_impossible(
    tmp_path,
):
    project = make_project(tmp_path / "p")
    manifest = manifest_of(project)
    manifest["options"]["template_options"]["addons"] = ["gone_addon"]
    with pytest.raises(RibError) as caught:
        template_diff(DEFAULT_TEMPLATE_DIR, project, manifest)
    assert caught.value.code == "diff_not_possible"
    assert caught.value.details["reason"] == "options_not_supported"
    assert caught.value.details["dropped"]


def test_a_name_that_is_no_longer_valid_makes_the_comparison_impossible(tmp_path):
    project = make_project(tmp_path / "p")
    manifest = manifest_of(project)
    manifest["options"]["project_name"] = "!!!"
    with pytest.raises(RibError) as caught:
        template_diff(DEFAULT_TEMPLATE_DIR, project, manifest)
    assert caught.value.code == "diff_not_possible"


def test_a_template_that_cannot_be_rendered_is_a_clear_answer_not_a_step_failure(
    tmp_path, template
):
    project = make_project(tmp_path / "p", template_dir=template)
    (template / "project" / "README.md.jinja").write_text("{% if %}", "utf-8")
    before = snapshot(project)
    with pytest.raises(RibError) as caught:
        diff(project, template)
    assert caught.value.code == "diff_not_possible"
    assert caught.value.details == {"reason": "render_failed"}
    assert snapshot(project) == before


def test_a_missing_template_is_reported(tmp_path):
    project = make_project(tmp_path / "p")
    with pytest.raises(RibError) as caught:
        diff(project, tmp_path / "nowhere" / "template")
    assert caught.value.details == {"reason": "template_missing"}


# --- the request ---------------------------------------------------------------------


def test_the_request_answers_for_a_listed_project(engine, root):
    project = make_project(root / "alpha")
    (project / PROBE).write_text("# mine\n", "utf-8")
    reply = call(engine, "project_template_diff", path=str(project))
    assert reply["ok"] is True, reply
    assert reply["files"] == [{"path": PROBE, "state": "yours"}]
    assert set(reply) >= {"files", "counts", "not_compared", "template_revision"}
    assert set(reply["counts"]) == {"same", *STATES}


def test_the_request_refuses_a_path_that_is_not_listed(engine, root, tmp_path):
    project = make_project(tmp_path / "outside-the-root")
    reply = call(engine, "project_template_diff", path=str(project))
    assert reply["type"] == "error"
    assert reply["code"] == "project_not_found"


def test_the_request_needs_a_readable_manifest(engine, root):
    project = make_project(root / "alpha")
    (project / ".rib" / "manifest.json").write_text("{not json", "utf-8")
    reply = call(engine, "project_template_diff", path=str(project))
    assert reply["type"] == "error"
    assert reply["code"] == "not_a_rib_project"
    assert reply["details"]["reason"] == "manifest_unreadable"


def test_the_request_gives_the_error_with_its_reason(engine, root):
    project = make_project(root / "alpha")
    manifest = manifest_of(project)
    manifest["options"]["template_options"]["addons"] = ["gone_addon"]
    (project / ".rib" / "manifest.json").write_text(json.dumps(manifest), "utf-8")
    reply = call(engine, "project_template_diff", path=str(project))
    assert reply["type"] == "error"
    assert reply["code"] == "diff_not_possible"
    assert reply["details"]["reason"] == "options_not_supported"


def test_the_request_needs_a_path(engine):
    reply = call(engine, "project_template_diff")
    assert reply["type"] == "error"
    assert reply["code"] == "invalid_request"


def test_the_request_runs_no_program(engine, root):
    project = make_project(root / "alpha")
    tools = engine.tools
    assert isinstance(tools, FakeTools)
    reply = call(engine, "project_template_diff", path=str(project))
    assert reply["ok"] is True
    assert tools.commands == [] and tools.started == []


def test_only_clean_relative_paths_are_taken_from_the_manifest():
    from rib.refit import _relative

    for good in (".gitignore", "src/pkg/__init__.py", "frontend/package.json"):
        assert _relative(good) == good
    for bad in (
        "../outside.txt",
        "/etc/hostname",
        "a/../../b",
        "a\\b",
        "C:/x",
        "",
        "a//b",
        "./x",
        "x\0y",
        "a" * 501,
        5,
        None,
    ):
        assert _relative(bad) is None, bad


# --- the desktop part -----------------------------------------------------------------


def test_a_fresh_desktop_project_has_no_differences(tmp_path):
    project = make_project(tmp_path / "p", ecosystems=("frontend", "desktop"))
    result = diff(project)
    assert result["files"] == []
    assert "src-tauri/tauri.conf.json" in manifest_of(project)["files"]


def test_a_desktop_project_with_its_own_identifier_has_no_differences(tmp_path):
    project = make_project(
        tmp_path / "p",
        ecosystems=("python", "frontend", "desktop"),
        options={"desktop_identifier": "org.meine-firma.probe"},
    )
    result = diff(project)
    assert result["files"] == []
    config = (project / "frontend/src-tauri/tauri.conf.json").read_text("utf-8")
    assert "org.meine-firma.probe" in config


def test_cargo_lock_and_the_build_folder_are_never_part_of_the_comparison(tmp_path):
    project = make_project(tmp_path / "p", ecosystems=("frontend", "desktop"))
    (project / "src-tauri/Cargo.lock").write_text("# made later\n")
    (project / "src-tauri/target").mkdir()
    (project / "src-tauri/target/junk.bin").write_bytes(b"x")
    result = diff(project)
    assert result["files"] == []
    assert "src-tauri/Cargo.lock" not in manifest_of(project)["files"]


def test_cargo_toml_with_your_own_crates_is_yours(tmp_path):
    project = make_project(tmp_path / "p", ecosystems=("frontend", "desktop"))
    cargo = project / "src-tauri/Cargo.toml"
    cargo.write_text(cargo.read_text("utf-8") + 'serde = "1"\n', "utf-8")
    assert states(diff(project))["src-tauri/Cargo.toml"] == "yours"


def test_a_new_project_from_a_desktop_project_derives_its_own_identifier(tmp_path):
    from rib.projects import project_draft

    project = make_project(
        tmp_path / "p",
        ecosystems=("frontend", "desktop"),
        options={"desktop_identifier": "org.meine-firma.probe"},
    )
    result = project_draft(manifest_of(project))
    assert result["dropped"] == []
    assert "desktop_identifier" not in result["draft"]["template_options"]
    assert result["draft"]["ecosystems"] == ["frontend", "desktop"]


# --- is there anything to take over? (project_update_check) --------------------------


def test_the_check_offers_nothing_for_a_fresh_or_only_your_own_change(engine, root):
    project = make_project(root / "p")
    message = {"path": str(project.resolve())}
    assert call(engine, "project_update_check", **message)["available"] is False
    (project / ".gitignore").write_text("mine\n", "utf-8")
    assert call(engine, "project_update_check", **message)["available"] is False


def test_the_check_offers_a_file_only_the_template_changed(tmp_path, template):
    project = make_project(tmp_path / "p", template_dir=template)
    with (template / "project" / ".gitignore.jinja").open(
        "a", encoding="utf-8"
    ) as file:
        file.write("newer\n")
    assert update_available(template, project, manifest_of(project)) is True


def test_the_drivers_in_go_mod_are_never_taken_back(tmp_path):
    project = make_project(tmp_path / "p", ecosystems=("go",))
    with (project / "go.mod").open("a", encoding="utf-8") as file:
        file.write("\nrequire example.com/driver v1.0.0\n")
    # As after `go get` at creation: the manifest records the file with the driver.
    data = manifest_of(project)
    data["files"]["go.mod"] = manifest_module.file_digest(project / "go.mod")
    with plan_update(DEFAULT_TEMPLATE_DIR, project, data) as plan:
        assert "go.mod" not in [item["path"] for item in plan.update]
        assert "go.mod" in plan.by_hand
