"""Taking over template files (docs/contract.md, section 5.9), with real git."""

import hashlib
import shutil
import sys
from pathlib import Path

import pytest
from test_refit import PROBE, call, make_project, manifest_of
from test_refit_add import GitTools, git

from rib import refit as refit_module
from rib.errors import RibError
from rib.refit import template_diff, update_from_template, update_preview
from rib.render import DEFAULT_TEMPLATE_DIR


@pytest.fixture
def template(tmp_path) -> Path:
    """A copy of the template (and its frontend templates) that a test may change."""
    base = tmp_path / "template-copy"
    shutil.copytree(DEFAULT_TEMPLATE_DIR, base / "template")
    shutil.copytree(
        DEFAULT_TEMPLATE_DIR.with_name("template_frontend"), base / "template_frontend"
    )
    return base / "template"


@pytest.fixture
def tools():
    return GitTools()


def committed(tmp_path, template, **options) -> Path:
    project = make_project(tmp_path / "p", template_dir=template, **options)
    git(project, "init", "-q", "-b", "main")
    git(project, "add", "-A")
    git(project, "commit", "-q", "-m", "start")
    return project


def change_gitignore(template: Path, extra: str = "\n.newrule\n") -> None:
    path = template / "project" / ".gitignore.jinja"
    path.write_text(path.read_text("utf-8") + extra, "utf-8")


def preview(tools, template, project, files=None):
    return update_preview(tools, template, project, manifest_of(project), files)


def update(tools, template, project, files=None, *, run_checks=False):
    events: list[dict] = []
    result = update_from_template(
        tools,
        template,
        project,
        manifest_of(project),
        files,
        run_checks=run_checks,
        emit=events.append,
        request_id="u1",
    )
    return result, events


def blocked(tools, template, project, files=None) -> RibError:
    with pytest.raises(RibError) as caught:
        update(tools, template, project, files)
    return caught.value


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes().replace(b"\r\n", b"\n")).hexdigest()


def branches(project: Path) -> list[str]:
    return git(project, "branch", "--format=%(refname:short)").split()


# --- the preview -----------------------------------------------------------------------


def test_the_preview_names_what_would_be_replaced_and_writes_nothing(
    tmp_path, template, tools
):
    project = committed(tmp_path, template)
    change_gitignore(template)
    before = (project / PROBE).read_bytes()
    reply = preview(tools, template, project)
    assert reply["update"] == [{"path": PROBE, "action": "replace"}]
    assert reply["skip"] == []
    assert "pyproject.toml" in reply["by_hand"]
    assert "README.md" in reply["by_hand"]
    assert reply["blocked"] is None
    assert reply["branch"] == "rib-refit"
    assert reply["checks"] == ["pytest", "ruff", "ty"]
    assert reply["needs_install"] is False
    assert (project / PROBE).read_bytes() == before
    assert git(project, "status", "--porcelain") == ""


def test_the_preview_of_a_current_project_has_nothing_to_update(
    tmp_path, template, tools
):
    project = committed(tmp_path, template)
    reply = preview(tools, template, project)
    assert reply["update"] == []
    assert reply["blocked"] == "nothing_to_update"
    assert reply["branch"] is None


def test_files_you_changed_are_left_alone_and_named(tmp_path, template, tools):
    project = committed(tmp_path, template)
    change_gitignore(template)
    (project / PROBE).write_text("# mine\n", "utf-8")
    git(project, "commit", "-q", "-am", "mine")
    reply = preview(tools, template, project)
    assert reply["update"] == []
    assert reply["skip"] == [
        {"path": PROBE, "state": "both_changed", "reason": "both_changed"}
    ]
    assert reply["blocked"] == "nothing_to_update"


def test_a_file_only_you_changed_is_not_taken_over(tmp_path, template, tools):
    project = committed(tmp_path, template)
    (project / PROBE).write_text("# mine\n", "utf-8")
    git(project, "commit", "-q", "-am", "mine")
    reply = preview(tools, template, project)
    assert reply["skip"] == [
        {"path": PROBE, "state": "yours", "reason": "changed_by_you"}
    ]


def test_a_file_the_template_dropped_is_reported_and_never_deleted(
    tmp_path, template, tools
):
    project = committed(tmp_path, template)
    (template / "project" / ".gitignore.jinja").unlink()
    reply = preview(tools, template, project)
    assert reply["skip"] == [
        {"path": PROBE, "state": "removed_in_template", "reason": "removed_in_template"}
    ]
    assert reply["update"] == []
    assert (project / PROBE).exists()


def test_a_file_you_deleted_is_not_brought_back(tmp_path, template, tools):
    project = committed(tmp_path, template)
    (project / PROBE).unlink()
    git(project, "commit", "-q", "-am", "gone")
    reply = preview(tools, template, project)
    assert reply["skip"] == [
        {"path": PROBE, "state": "deleted_by_you", "reason": "deleted_by_you"}
    ]
    assert reply["update"] == []


def test_a_new_template_file_is_created_where_the_way_is_free(
    tmp_path, template, tools
):
    project = committed(tmp_path, template)
    (template / "project" / "CONTRIBUTING.md").write_text("Welcome\n", "utf-8")
    reply = preview(tools, template, project)
    assert reply["update"] == [{"path": "CONTRIBUTING.md", "action": "create"}]


def test_a_new_template_file_with_a_folder_in_the_way_is_skipped(
    tmp_path, template, tools
):
    project = committed(tmp_path, template)
    (template / "project" / "CONTRIBUTING.md").write_text("Welcome\n", "utf-8")
    (project / "CONTRIBUTING.md").mkdir()
    reply = preview(tools, template, project)
    assert reply["update"] == []
    assert reply["skip"] == [
        {"path": "CONTRIBUTING.md", "state": "new_in_template", "reason": "exists"}
    ]


# --- taking over -----------------------------------------------------------------------


def test_a_file_the_template_changed_is_replaced_on_its_own_branch(
    tmp_path, template, tools
):
    project = committed(tmp_path, template)
    change_gitignore(template)
    result, events = update(tools, template, project)
    assert result["branch"] == "rib-refit"
    assert result["previous_branch"] == "main"
    assert result["replaced"] == [PROBE]
    assert result["created"] == []
    assert result["revision_updated"] is True
    assert result["needs_install"] is False
    assert ".newrule" in (project / PROBE).read_text("utf-8")
    assert git(project, "branch", "--show-current") == "rib-refit"
    assert git(project, "status", "--porcelain").count("\n") == 1  # two files changed
    manifest = manifest_of(project)
    assert manifest["files"][PROBE] == digest(project / PROBE)
    assert (
        manifest["template_revision"]
        == template_diff(template, project, manifest)["template_revision"]["current"]
    )
    assert template_diff(template, project, manifest)["files"] == []
    steps = [(e["step"], e["status"]) for e in events if "status" in e]
    assert ("write_files", "done") in steps and ("run_checks", "skipped") in steps


def test_a_new_template_file_is_created_and_recorded(tmp_path, template, tools):
    project = committed(tmp_path, template)
    (template / "project" / "CONTRIBUTING.md").write_text("Welcome\n", "utf-8")
    result, _ = update(tools, template, project)
    assert result["created"] == ["CONTRIBUTING.md"]
    assert (project / "CONTRIBUTING.md").read_text("utf-8") == "Welcome\n"
    assert "CONTRIBUTING.md" in manifest_of(project)["files"]


def test_a_chosen_part_leaves_the_revision_where_it_was(tmp_path, template, tools):
    project = committed(tmp_path, template)
    change_gitignore(template)
    (template / "project" / "CONTRIBUTING.md").write_text("Welcome\n", "utf-8")
    old_revision = manifest_of(project)["template_revision"]
    result, _ = update(tools, template, project, [PROBE])
    assert result["replaced"] == [PROBE]
    assert result["created"] == []
    assert result["revision_updated"] is False
    assert manifest_of(project)["template_revision"] == old_revision
    assert not (project / "CONTRIBUTING.md").exists()
    after = template_diff(template, project, manifest_of(project))
    assert [f["path"] for f in after["files"]] == ["CONTRIBUTING.md"]


def test_files_that_are_left_alone_do_not_stop_the_revision(tmp_path, template, tools):
    project = committed(tmp_path, template)
    (project / "notes.md").write_text("mine\n", "utf-8")
    git(project, "add", "-A")
    git(project, "commit", "-q", "-m", "notes")
    change_gitignore(template)
    result, _ = update(tools, template, project)
    assert result["revision_updated"] is True


@pytest.mark.skipif(sys.platform == "win32", reason="file modes differ on Windows")
def test_the_permissions_of_a_replaced_file_stay(tmp_path, template, tools):
    project = committed(tmp_path, template)
    (project / PROBE).chmod(0o755)
    git(project, "commit", "-q", "-am", "mode")
    change_gitignore(template)
    update(tools, template, project)
    assert (project / PROBE).stat().st_mode & 0o777 == 0o755


# --- what blocks it ----------------------------------------------------------------------


def test_nothing_is_done_without_a_git_repository(tmp_path, template, tools):
    project = make_project(tmp_path / "p", template_dir=template)
    change_gitignore(template)
    reply = preview(tools, template, project)
    assert reply["blocked"] == "not_a_repo"
    error = blocked(tools, template, project)
    assert error.code == "refit_blocked"
    assert error.details["reason"] == "not_a_repo"
    assert ".newrule" not in (project / PROBE).read_text("utf-8")


def test_an_unclean_tree_blocks_it(tmp_path, template, tools):
    project = committed(tmp_path, template)
    change_gitignore(template)
    (project / "scratch.txt").write_text("x", "utf-8")
    assert preview(tools, template, project)["blocked"] == "dirty"
    error = blocked(tools, template, project)
    assert error.details["reason"] == "dirty"
    assert branches(project) == ["main"]


def test_nothing_to_update_blocks_it_without_a_branch(tmp_path, template, tools):
    project = committed(tmp_path, template)
    error = blocked(tools, template, project)
    assert error.code == "refit_blocked"
    assert error.details["reason"] == "nothing_to_update"
    assert branches(project) == ["main"]


def test_a_taken_branch_name_gets_a_number(tmp_path, template, tools):
    project = committed(tmp_path, template)
    # a branch of that name with work of its own
    git(project, "switch", "-q", "-c", "rib-refit")
    git(project, "commit", "-q", "--allow-empty", "-m", "own")
    git(project, "switch", "-q", "-")
    change_gitignore(template)
    result, _ = update(tools, template, project)
    assert result["branch"] == "rib-refit-2"


# --- the choice of files -------------------------------------------------------------------


@pytest.mark.parametrize(
    "files",
    [
        "x",
        [],
        [3],
        ["nope.txt"],
        ["../outside.txt"],
        ["pyproject.toml"],
        [PROBE, PROBE],
    ],
)
def test_a_choice_that_is_not_in_the_plan_is_an_invalid_request(
    tmp_path, template, tools, files
):
    project = committed(tmp_path, template)
    change_gitignore(template)
    (project / "README.md").write_text("mine\n", "utf-8")
    git(project, "commit", "-q", "-am", "readme")
    before = (project / PROBE).read_bytes()
    for run in (
        lambda: preview(tools, template, project, files),
        lambda: update(tools, template, project, files),
    ):
        with pytest.raises(RibError) as caught:
            run()
        assert caught.value.code == "invalid_request"
        assert caught.value.details["field"] == "files"
    assert (project / PROBE).read_bytes() == before
    assert branches(project) == ["main"]


def test_a_file_that_is_left_alone_cannot_be_chosen(tmp_path, template, tools):
    project = committed(tmp_path, template)
    change_gitignore(template)
    (template / "project" / "CONTRIBUTING.md").write_text("Welcome\n", "utf-8")
    (project / "CONTRIBUTING.md").mkdir()
    with pytest.raises(RibError) as caught:
        update(tools, template, project, ["CONTRIBUTING.md"])
    assert caught.value.code == "invalid_request"
    assert caught.value.details["path"] == "CONTRIBUTING.md"


# --- when a file changes under it ----------------------------------------------------------


class ChangingTools(GitTools):
    """Writes into a file of the project right after the branch was made."""

    def __init__(self, target: Path | None = None):
        super().__init__()
        self.target = target

    def run(self, argv, *, cwd, on_line, timeout=600):
        done = super().run(argv, cwd=cwd, on_line=on_line, timeout=timeout)
        if self.target is not None and argv[:2] == ["git", "switch"]:
            self.target.write_text("# changed meanwhile\n", "utf-8")
        return done


def test_a_file_that_changed_since_the_preview_stops_everything(tmp_path, template):
    project = committed(tmp_path, template)
    change_gitignore(template)
    (template / "project" / "CONTRIBUTING.md").write_text("Welcome\n", "utf-8")
    tools = ChangingTools(project / PROBE)
    with pytest.raises(RibError) as caught:
        update(tools, template, project)
    error = caught.value
    assert error.code == "file_changed"
    assert error.details["path"] == PROBE
    assert error.details["rolled_back"] is True
    assert (project / PROBE).read_text("utf-8") == "# changed meanwhile\n"
    assert not (project / "CONTRIBUTING.md").exists()
    assert git(project, "branch", "--show-current") == "main"
    assert branches(project) == ["main"]
    assert "rib-refit" not in branches(project)


def test_a_failure_while_writing_puts_the_replaced_files_back(
    tmp_path, template, tools, monkeypatch
):
    project = committed(tmp_path, template)
    change_gitignore(template)
    (template / "project" / "CONTRIBUTING.md").write_text("Welcome\n", "utf-8")
    original = (project / PROBE).read_bytes()
    original_manifest = (project / ".rib" / "manifest.json").read_bytes()

    def broken(*_args, **_kwargs):
        raise OSError("disk full")

    monkeypatch.setattr(refit_module, "_replace_manifest", broken)
    with pytest.raises(RibError) as caught:
        update(tools, template, project)
    error = caught.value
    assert error.code == "step_failed"
    assert error.details["step"] == "write_manifest"
    assert error.details["rolled_back"] is True
    assert (project / PROBE).read_bytes() == original
    assert not (project / "CONTRIBUTING.md").exists()
    assert (project / ".rib" / "manifest.json").read_bytes() == original_manifest
    assert branches(project) == ["main"]
    assert git(project, "status", "--porcelain") == ""


def test_a_failed_branch_step_leaves_the_project_alone(tmp_path, template, tools):
    project = committed(tmp_path, template)
    change_gitignore(template)
    tools.fail[("git", "switch")] = (128, ["fatal"])
    before = (project / PROBE).read_bytes()
    with pytest.raises(RibError) as caught:
        update(tools, template, project)
    assert caught.value.code == "step_failed"
    assert (project / PROBE).read_bytes() == before
    assert git(project, "status", "--porcelain") == ""


# --- the checks ------------------------------------------------------------------------------


def test_the_checks_run_after_the_files_are_written(tmp_path, template, tools):
    project = committed(tmp_path, template)
    change_gitignore(template)
    result, _ = update(tools, template, project, run_checks=True)
    assert result["checks"] == [
        {"name": "pytest", "ok": True},
        {"name": "ruff", "ok": True},
        {"name": "ty", "ok": True},
    ]


def test_a_failing_check_is_reported_and_nothing_is_taken_back(
    tmp_path, template, tools
):
    project = committed(tmp_path, template)
    change_gitignore(template)
    tools.fail[("uv", "run", "ruff")] = (1, ["E501"])
    result, _ = update(tools, template, project, run_checks=True)
    assert {"name": "ruff", "ok": False} in result["checks"]
    assert ".newrule" in (project / PROBE).read_text("utf-8")
    assert git(project, "branch", "--show-current") == "rib-refit"


def test_a_new_package_json_skips_the_npm_checks_and_asks_for_an_install(
    tmp_path, template, tools
):
    project = committed(tmp_path, template, ecosystems=("python", "frontend"))
    package = template.with_name("template_frontend") / "vue" / "project"
    path = package / "package.json.jinja"
    text = path.read_text("utf-8")
    path.write_text(
        text.replace('"scripts": {', '"scripts": {\n    "extra": "true",', 1), "utf-8"
    )
    reply = preview(tools, template, project)
    assert [item["path"] for item in reply["update"]] == ["frontend/package.json"]
    assert reply["needs_install"] is True
    assert reply["checks"] == ["pytest", "ruff", "ty"]
    result, _ = update(tools, template, project, run_checks=True)
    assert result["needs_install"] is True
    assert result["replaced"] == ["frontend/package.json"]
    skipped = [c for c in result["checks"] if "skipped" in c]
    assert [c["name"] for c in skipped] == ["lint", "test", "build"]
    assert all(c["skipped"] == "needs_install" for c in skipped)
    assert not any(
        "lint" in command or "build" in command for command in tools.commands
    )


# --- through the engine ----------------------------------------------------------------------


def test_the_engine_answers_the_preview_and_refuses_an_empty_update(engine, root):
    project = make_project(root / "alpha")
    git(project, "init", "-q", "-b", "main")
    git(project, "add", "-A")
    git(project, "commit", "-q", "-m", "start")
    reply = call(engine, "project_update_preview", path=str(project))
    assert reply["ok"] is True, reply
    assert reply["blocked"] == "nothing_to_update"
    assert reply["update"] == []
    refused = engine.handle(
        {"v": 1, "id": "u2", "type": "update_from_template", "path": str(project)}
    )[-1]
    assert refused["type"] == "error"
    assert refused["code"] == "refit_blocked"
    assert refused["details"]["reason"] == "nothing_to_update"


def test_the_engine_refuses_a_bad_file_list_and_a_bad_flag(engine, root):
    project = make_project(root / "alpha")
    reply = call(engine, "project_update_preview", path=str(project), files="x")
    assert reply["code"] == "invalid_request"
    bad = engine.handle(
        {
            "v": 1,
            "id": "u3",
            "type": "update_from_template",
            "path": str(project),
            "run_checks": "yes",
        }
    )[-1]
    assert bad["code"] == "invalid_request"
