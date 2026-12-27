"""Bringing a branch into the default branch (docs/contract.md, 5.23), with real git."""

import subprocess

import pytest

from rib.errors import RibError
from rib.merge import merge_into_default, merge_preview
from rib.publish import push_preview, push_project
from rib.refit import _free_branch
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


def branches(folder, *args):
    listed = git(folder, "branch", *args, "--format=%(refname:short)")
    return listed.splitlines()


def run(folder):
    events = []
    result = merge_into_default(
        SubprocessTools(), folder, emit=events.append, request_id="r"
    )
    return result, events


def preview(folder):
    return merge_preview(SubprocessTools(), folder)


def test_the_branch_arrives_in_main_and_its_name_goes(folder):
    tip = git(folder, "rev-parse", "HEAD")
    assert preview(folder) == {
        "branch": "rib-refit",
        "detached": False,
        "target": "main",
        "commits": 1,
        "has_remote": False,
        "removes_branches": ["rib-refit"],
        "blocked": None,
    }
    result, events = run(folder)
    assert result == {
        "branch": "rib-refit",
        "target": "main",
        "merged": 1,
        "has_remote": False,
        "removed_branches": ["rib-refit"],
        "kept_branches": [],
    }
    assert git(folder, "symbolic-ref", "--short", "HEAD") == "main"
    assert git(folder, "rev-parse", "HEAD") == tip
    assert branches(folder) == ["main"]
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


def test_only_ribs_own_merged_branches_go(folder):
    git(folder, "branch", "mine")
    git(folder, "branch", "rib-refit-old", "main")
    git(folder, "branch", "rib-refit-7", "main")
    git(folder, "switch", "-q", "-c", "rib-refit-2", "main")
    commit(folder, "unmerged")
    git(folder, "switch", "-q", "rib-refit")
    result, _ = run(folder)
    assert result["removed_branches"] == ["rib-refit", "rib-refit-7"]
    assert branches(folder) == ["main", "mine", "rib-refit-2", "rib-refit-old"]


def test_a_merged_name_is_used_again_and_an_unmerged_one_is_not(folder):
    tools = SubprocessTools()
    assert _free_branch(tools, folder) == "rib-refit-2"  # the current one stays
    git(folder, "switch", "-q", "main")
    assert _free_branch(tools, folder) == "rib-refit-2"  # work of its own
    git(folder, "merge", "-q", "--ff-only", "rib-refit")
    assert _free_branch(tools, folder) == "rib-refit"


@pytest.fixture
def pushed(folder, tmp_path):
    """main and three branches of Rib on a remote; rib-refit is merged locally."""
    bare = tmp_path / "bare.git"
    git(tmp_path, "init", "-q", "--bare", str(bare))
    git(folder, "remote", "add", "origin", str(bare))
    git(folder, "push", "-q", "-u", "origin", "main")
    git(folder, "push", "-q", "-u", "origin", "rib-refit")
    git(folder, "switch", "-q", "-c", "rib-refit-2", "main")
    commit(folder, "unmerged")
    git(folder, "push", "-q", "origin", "rib-refit-2")
    git(folder, "switch", "-q", "rib-refit")
    run(folder)
    return folder, bare


def push(folder):
    return push_project(
        SubprocessTools(), folder, emit=lambda event: None, request_id="p"
    )


def test_pushing_main_removes_the_merged_branch_there(pushed):
    folder, bare = pushed
    preview_ = push_preview(SubprocessTools(), folder)
    assert preview_["removes_remote_branches"] == ["rib-refit"]
    result = push(folder)
    assert result["removed_remote_branches"] == ["rib-refit"]
    assert result["kept_remote_branches"] == []
    assert branches(bare) == ["main", "rib-refit-2"]
    assert "origin/rib-refit" not in branches(folder, "-r")


def test_a_branch_that_moved_on_the_remote_stays(pushed):
    folder, bare = pushed
    other = git(folder, "rev-parse", "rib-refit-2")
    git(bare, "update-ref", "refs/heads/rib-refit", other)
    result = push(folder)
    assert result["removed_remote_branches"] == []
    assert result["kept_remote_branches"] == ["rib-refit"]
    assert git(bare, "rev-parse", "rib-refit") == other


def test_a_branch_already_gone_on_the_remote_is_no_complaint(pushed):
    folder, bare = pushed
    git(bare, "branch", "-q", "-D", "rib-refit")
    result = push(folder)
    assert result["removed_remote_branches"] == ["rib-refit"]
    assert result["kept_remote_branches"] == []
