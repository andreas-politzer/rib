"""Adding options to a project (docs/contract.md, section 5.8), with real git."""

import json
import os
import shutil
import stat
import subprocess
from pathlib import Path

import pytest
from helpers import FakeTools
from test_refit import PROBE, call, make_project, manifest_of

from rib import refit as refit_module
from rib.errors import RibError
from rib.tools import CommandResult

GIT_IDENTITY = ["-c", "user.name=Test", "-c", "user.email=test@example.invalid"]


class GitTools(FakeTools):
    """Git is real, every other program is only written down."""

    def run(self, argv, *, cwd, on_line, timeout=600):
        failing = any(tuple(argv[: len(prefix)]) == prefix for prefix in self.fail)
        if argv[0] != "git" or failing:
            return super().run(argv, cwd=cwd, on_line=on_line, timeout=timeout)
        self.commands.append(tuple(argv))
        done = subprocess.run(
            argv, cwd=cwd, capture_output=True, text=True, check=False
        )
        lines = (done.stdout + done.stderr).splitlines()
        for line in lines:
            on_line("stdout", line)
        return CommandResult(done.returncode, tail=lines[-20:])

    def capture(self, argv, *, cwd=None, timeout=30):
        if argv[0] != "git" or argv[1:3] == ["config", "user.name"]:
            return super().capture(argv, cwd=cwd, timeout=timeout)
        done = subprocess.run(
            argv, cwd=cwd, capture_output=True, text=True, check=False
        )
        return CommandResult(done.returncode, stdout=done.stdout)


@pytest.fixture
def tools():
    return GitTools()


def _make_writable(function, path, _info):
    """Git marks its object files read-only; Windows then refuses to delete them."""
    os.chmod(path, stat.S_IWRITE)
    function(path)


def git(folder: Path, *args: str) -> str:
    done = subprocess.run(
        ["git", *GIT_IDENTITY, *args],
        cwd=folder,
        capture_output=True,
        text=True,
        check=False,
    )
    assert done.returncode == 0, done.stderr
    return done.stdout.strip()


def committed_project(root: Path, name="alpha", **options) -> Path:
    project = make_project(root / name, **options)
    git(project, "init", "-q", "-b", "main")
    git(project, "add", "-A")
    git(project, "commit", "-q", "-m", "start")
    return project


def run_add(engine, project, options, **fields):
    return engine.handle(
        {
            "v": 1,
            "id": "a1",
            "type": "add_to_project",
            "path": str(project),
            "options": options,
            **fields,
        }
    )


def steps(replies):
    return [
        (e["step"], e["status"])
        for e in replies
        if e.get("type") == "progress" and "status" in e
    ]


# --- the preview -----------------------------------------------------------------------


def test_the_preview_says_what_would_be_added_and_writes_nothing(engine, root):
    project = committed_project(root)
    reply = call(engine, "project_addition_preview", path=str(project), options=["ci"])
    assert reply["ok"] is True, reply
    assert reply["available"] == ["ci", "dockerfile", "agents_md", "dependabot"]
    assert reply["would_add"] == [".github/workflows/ci.yml"]
    assert reply["would_skip"] == []
    assert reply["blocked"] is None
    assert reply["branch"] == "rib-refit"
    assert reply["checks"] == ["pytest", "ruff", "ty"]
    assert reply["git"]["is_repo"] is True
    assert not (project / ".github").exists()
    assert git(project, "status", "--porcelain") == ""


def test_the_preview_without_options_lists_what_is_available(engine, root):
    project = committed_project(root)
    reply = call(engine, "project_addition_preview", path=str(project))
    assert reply["available"] == ["ci", "dockerfile", "agents_md", "dependabot"]
    assert reply["would_add"] == []


def test_the_preview_for_a_frontend_project_has_the_frontend_files(engine, root):
    project = committed_project(root, ecosystems=("python", "frontend"))
    reply = call(
        engine, "project_addition_preview", path=str(project), options=["dockerfile"]
    )
    assert "frontend/Dockerfile" in reply["would_add"]
    assert "frontend/nginx.conf" in reply["would_add"]
    assert reply["checks"] == ["pytest", "ruff", "ty", "lint", "test", "build"]


def test_the_preview_refuses_unknown_and_enabled_options(engine, root):
    project = committed_project(root)
    bad = call(engine, "project_addition_preview", path=str(project), options=["x"])
    assert bad["code"] == "invalid_request"
    empty = call(engine, "project_addition_preview", path=str(project), options=[])
    assert empty["code"] == "invalid_request"


@pytest.mark.parametrize(
    ("prepare", "reason"),
    [
        ("dirty", "dirty"),
        ("detached", "detached"),
        ("no_repo", "not_a_repo"),
    ],
)
def test_the_preview_names_why_the_project_is_blocked(engine, root, prepare, reason):
    project = committed_project(root)
    if prepare == "dirty":
        (project / PROBE).write_text("# mine\n", "utf-8")
    elif prepare == "detached":
        git(project, "checkout", "-q", "--detach")
    else:
        shutil.rmtree(project / ".git", onerror=_make_writable)
    reply = call(engine, "project_addition_preview", path=str(project), options=["ci"])
    assert reply["ok"] is True
    assert reply["blocked"] == reason
    assert reply["would_add"] == [".github/workflows/ci.yml"]


def test_without_git_the_preview_is_not_blocked_for_a_missing_repo(engine, root):
    project = make_project(root / "plain")
    reply = call(
        engine,
        "project_addition_preview",
        path=str(project),
        options=["ci"],
        without_git=True,
    )
    assert reply["blocked"] is None
    assert reply["branch"] is None


def test_an_existing_file_is_skipped_and_never_overwritten(engine, root):
    project = committed_project(root)
    (project / "AGENTS.md").write_text("mine\n", "utf-8")
    git(project, "add", "-A")
    git(project, "commit", "-q", "-m", "agents")
    reply = call(
        engine, "project_addition_preview", path=str(project), options=["agents_md"]
    )
    assert reply["would_add"] == []
    assert reply["would_skip"] == [{"path": "AGENTS.md", "reason": "exists"}]
    assert reply["blocked"] == "nothing_to_add"


def test_a_link_in_the_way_is_skipped(engine, root, tmp_path):
    project = committed_project(root)
    elsewhere = tmp_path / "elsewhere"
    elsewhere.mkdir()
    (project / ".github").symlink_to(elsewhere, target_is_directory=True)
    git(project, "add", "-A")
    git(project, "commit", "-q", "-m", "link")
    reply = call(engine, "project_addition_preview", path=str(project), options=["ci"])
    assert reply["would_add"] == []
    assert reply["would_skip"] == [
        {"path": ".github/workflows/ci.yml", "reason": "link"}
    ]
    assert list(elsewhere.iterdir()) == []


# --- adding ----------------------------------------------------------------------------


def test_adding_makes_a_branch_writes_the_files_and_updates_the_manifest(
    engine, root, tools
):
    project = committed_project(root)
    replies = run_add(engine, project, ["ci"])
    result = replies[-1]
    assert result["ok"] is True, result
    assert result["branch"] == "rib-refit"
    assert result["previous_branch"] == "main"
    assert result["added"] == [".github/workflows/ci.yml"]
    assert result["skipped"] == []
    assert (project / ".github" / "workflows" / "ci.yml").is_file()
    assert git(project, "branch", "--show-current") == "rib-refit"
    assert (
        git(project, "log", "--oneline", "main").count("\n") == 0
    )  # nothing committed
    manifest = manifest_of(project)
    assert manifest["options"]["template_options"]["ci"] is True
    assert ".github/workflows/ci.yml" in manifest["files"]
    assert [c["name"] for c in result["checks"]] == ["pytest", "ruff", "ty"]
    assert all(c["ok"] for c in result["checks"])
    assert ("uv", "run", "pytest", "-q") in tools.commands


def test_after_adding_the_comparison_with_the_template_is_clean(engine, root):
    project = committed_project(root)
    run_add(engine, project, ["ci", "dockerfile", "agents_md"])
    diff = call(engine, "project_template_diff", path=str(project))
    assert diff["ok"] is True, diff
    assert diff["files"] == []


def test_adding_is_reported_step_by_step(engine, root):
    project = committed_project(root)
    replies = run_add(engine, project, ["ci"])
    assert replies[0]["type"] == "progress"
    assert [s["step"] for s in replies[0]["steps"]] == list(refit_module.STEPS)
    done = steps(replies)
    for step in refit_module.STEPS:
        assert (step, "done") in done


def test_adding_twice_is_blocked(engine, root):
    project = committed_project(root)
    run_add(engine, project, ["ci"])
    git(project, "add", "-A")
    git(project, "commit", "-q", "-m", "ci")
    again = run_add(engine, project, ["ci"])[-1]
    assert again["code"] == "refit_blocked"
    assert again["details"]["reason"] == "already_enabled"


def test_the_branch_name_avoids_a_taken_one(engine, root):
    project = committed_project(root)
    # a branch of that name with work of its own
    git(project, "switch", "-q", "-c", "rib-refit")
    git(project, "commit", "-q", "--allow-empty", "-m", "own")
    git(project, "switch", "-q", "-")
    result = run_add(engine, project, ["agents_md"])[-1]
    assert result["branch"] == "rib-refit-2"


@pytest.mark.parametrize("prepare", ["dirty", "detached"])
def test_adding_is_blocked_and_changes_nothing(engine, root, prepare):
    project = committed_project(root)
    if prepare == "dirty":
        (project / PROBE).write_text("# mine\n", "utf-8")
    else:
        git(project, "checkout", "-q", "--detach")
    before = manifest_of(project)
    reply = run_add(engine, project, ["ci"])[-1]
    assert reply["code"] == "refit_blocked"
    assert reply["details"]["reason"] == prepare
    assert not (project / ".github").exists()
    assert manifest_of(project) == before


def test_adding_without_a_repo_needs_the_explicit_word(engine, root):
    project = make_project(root / "plain")
    refused = run_add(engine, project, ["agents_md"])[-1]
    assert refused["code"] == "refit_blocked"
    assert refused["details"]["reason"] == "not_a_repo"
    assert not (project / "AGENTS.md").exists()
    allowed = run_add(engine, project, ["agents_md"], without_git=True)[-1]
    assert allowed["ok"] is True, allowed
    assert allowed["branch"] is None
    assert (project / "AGENTS.md").is_file()


def test_a_failing_check_is_reported_but_the_files_stay(engine, root, tools):
    project = committed_project(root)
    tools.fail[("uv", "run", "ruff")] = (1, ["E501"])
    result = run_add(engine, project, ["ci"])[-1]
    assert result["ok"] is True
    assert {c["name"]: c["ok"] for c in result["checks"]} == {
        "pytest": True,
        "ruff": False,
        "ty": True,
    }
    assert (project / ".github" / "workflows" / "ci.yml").is_file()


def test_checks_can_be_left_out(engine, root, tools):
    project = committed_project(root)
    result = run_add(engine, project, ["ci"], run_checks=False)[-1]
    assert result["checks"] == []
    assert not tools.ran("uv", "run")


def test_a_failure_while_writing_takes_everything_back(engine, root, monkeypatch):
    project = committed_project(root)
    before = manifest_of(project)

    def broken(root_, data):
        raise OSError("disk full")

    monkeypatch.setattr(refit_module, "_replace_manifest", broken)
    reply = run_add(engine, project, ["ci", "dockerfile"])[-1]
    assert reply["type"] == "error"
    assert reply["code"] == "step_failed"
    assert reply["details"]["rolled_back"] is True
    assert not (project / ".github").exists()
    assert not (project / "Dockerfile").exists()
    assert git(project, "branch", "--show-current") == "main"
    assert git(project, "branch", "--list", "rib-refit") == ""
    assert manifest_of(project) == before
    assert git(project, "status", "--porcelain") == ""


def test_a_failed_branch_step_leaves_the_project_alone(engine, root, tools):
    project = committed_project(root)
    tools.fail[("git", "switch")] = (128, ["fatal"])
    reply = run_add(engine, project, ["ci"])[-1]
    assert reply["code"] == "step_failed"
    assert reply["details"]["step"] == "create_branch"
    assert not (project / ".github").exists()


def test_a_file_that_appears_after_the_preview_is_not_overwritten(
    engine, root, monkeypatch
):
    project = committed_project(root)
    real = refit_module._in_the_way
    seen = {"calls": 0}

    def late(root_, relative):
        seen["calls"] += 1
        if seen["calls"] == 2:  # the second look is the one while writing
            (root_ / "AGENTS.md").write_text("late\n", "utf-8")
        return real(root_, relative)

    monkeypatch.setattr(refit_module, "_in_the_way", late)
    result = run_add(engine, project, ["agents_md"])[-1]
    assert (project / "AGENTS.md").read_text("utf-8") == "late\n"
    assert result["ok"] is True
    assert result["added"] == []
    assert result["skipped"] == [{"path": "AGENTS.md", "reason": "exists"}]


def test_the_request_checks_its_fields(engine, root):
    project = committed_project(root)
    bad = run_add(engine, project, ["ci"], without_git="yes")[-1]
    assert bad["code"] == "invalid_request"
    missing = engine.handle({"v": 1, "id": "a2", "type": "add_to_project"})[-1]
    assert missing["code"] == "invalid_request"


def test_a_project_that_is_not_listed_is_refused(engine, tmp_path):
    outside = make_project(tmp_path / "outside")
    reply = run_add(engine, outside, ["ci"])[-1]
    assert reply["code"] == "project_not_found"


def test_unexpected_errors_never_leak(engine, root, monkeypatch):
    project = committed_project(root)

    def boom(*args, **kwargs):
        raise RuntimeError("secret detail")

    monkeypatch.setattr(refit_module, "_make_folders", boom)
    reply = run_add(engine, project, ["ci"])[-1]
    assert reply["code"] == "step_failed"
    assert "secret" not in json.dumps(reply)
    assert not (project / ".github").exists()
    assert git(project, "branch", "--show-current") == "main"


def test_plan_addition_does_not_need_git(tmp_path):
    from rib.render import DEFAULT_TEMPLATE_DIR

    project = make_project(tmp_path / "p")
    manifest = manifest_of(project)
    with refit_module.plan_addition(
        DEFAULT_TEMPLATE_DIR, project, manifest, ["agents_md"]
    ) as plan:
        assert plan.add == ["AGENTS.md"]
    with pytest.raises(RibError):
        refit_module.checked_options(["nope"], manifest)


def test_after_adding_the_list_names_the_new_option(engine, root):
    project = committed_project(root)
    before = call(engine, "list_projects")["projects"][0]
    assert before["extras"] == []
    run_add(engine, project, ["ci", "agents_md"])
    after = call(engine, "list_projects")["projects"][0]
    assert after["extras"] == ["ci", "agents_md"]
