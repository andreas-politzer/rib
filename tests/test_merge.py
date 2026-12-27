"""Bringing a branch into the default branch (docs/contract.md, 5.23), with real git."""

import subprocess

import pytest

from rib.errors import RibError
from rib.merge import merge_into_default, merge_preview
from rib.tools import SubprocessTools


def git(folder, *args):
    done = subprocess.run(
        ["git", *args], cwd=folder, check=True, capture_output=True, text=True
    )
    return done.stdout.strip()


def commit(folder, name):
    (folder / name).write_text(name)
    git(folder, "add", name)
    git(folder, "commit", "-m", name)
    return git(folder, "rev-parse", "HEAD")


@pytest.fixture
def folder(tmp_path, monkeypatch):
    for key in ("AUTHOR", "COMMITTER"):
        monkeypatch.setenv(f"GIT_{key}_NAME", "Test")
        monkeypatch.setenv(f"GIT_{key}_EMAIL", "test@example.invalid")
    monkeypatch.setenv("GIT_CONFIG_GLOBAL", str(tmp_path / "gitconfig"))
    monkeypatch.setenv("GIT_CONFIG_NOSYSTEM", "1")
    project = tmp_path / "project"
    project.mkdir()
    git(project, "init", "-b", "main")
    commit(project, "one")
    git(project, "switch", "-c", "rib-refit")
    commit(project, "two")
    return project


def run(folder):
    events = []
    result = merge_into_default(
        SubprocessTools(), folder, emit=events.append, request_id="r"
    )
    return result, events


def preview(folder):
    return merge_preview(SubprocessTools(), folder)


def test_the_branch_arrives_in_main_and_stays(folder):
    tip = git(folder, "rev-parse", "HEAD")
    assert preview(folder) == {
        "branch": "rib-refit",
        "detached": False,
        "target": "main",
        "commits": 1,
        "has_remote": False,
        "blocked": None,
    }
    result, events = run(folder)
    assert result == {
        "branch": "rib-refit",
        "target": "main",
        "merged": 1,
        "has_remote": False,
    }
    assert git(folder, "symbolic-ref", "--short", "HEAD") == "main"
    assert git(folder, "rev-parse", "HEAD") == tip
    assert git(folder, "rev-parse", "rib-refit") == tip
    assert [e["status"] for e in events if e.get("step") and "status" in e][
        -1
    ] == "done"


def test_a_chain_of_branches_arrives_at_once(folder):
    git(folder, "switch", "-c", "rib-refit-2")
    tip = commit(folder, "three")
    result, _ = run(folder)
    assert result["merged"] == 2
    assert git(folder, "rev-parse", "main") == tip


def assert_blocked(folder, reason):
    before = git(folder, "rev-parse", "main", "HEAD")
    assert preview(folder)["blocked"] == reason
    with pytest.raises(RibError) as error:
        run(folder)
    assert error.value.code == "publish_blocked"
    assert error.value.details["reason"] == reason
    assert git(folder, "rev-parse", "main", "HEAD") == before


def test_open_changes_block(folder):
    (folder / "new").write_text("x")
    assert_blocked(folder, "uncommitted_changes")


def test_main_that_moved_on_blocks(folder):
    git(folder, "switch", "main")
    commit(folder, "other")
    git(folder, "switch", "rib-refit")
    assert_blocked(folder, "diverged")


def test_a_newer_main_on_the_remote_blocks(folder):
    git(folder, "switch", "-c", "elsewhere", "main")
    other = commit(folder, "other")
    git(folder, "update-ref", "refs/remotes/origin/main", other)
    git(folder, "switch", "rib-refit")
    assert_blocked(folder, "diverged")


def test_nothing_to_merge(folder):
    git(folder, "switch", "-c", "empty", "main")
    assert_blocked(folder, "nothing_to_merge")


def test_already_on_main(folder):
    git(folder, "switch", "main")
    assert preview(folder)["blocked"] == "default_branch"


def test_detached(folder):
    git(folder, "switch", "--detach")
    assert preview(folder)["blocked"] == "detached"


def test_no_default_branch(folder):
    git(folder, "branch", "-m", "main", "trunk")
    assert preview(folder)["blocked"] == "no_default_branch"


def test_not_a_repository(tmp_path):
    assert preview(tmp_path)["blocked"] == "not_a_repo"
