"""Bringing a branch into the default branch (docs/contract.md, 5.23), with real git."""

import subprocess

import pytest

from rib.errors import RibError
from rib.merge import merge_into_default, merge_preview
from rib.projects import project_status
from rib.publish import commit_preview, push_preview, push_project
from rib.refit import _free_branch
from rib.tools import CommandResult, SubprocessTools
from rib.workstates import cleanup_branch, list_branches, switch_branch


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


def test_status_names_a_side_branch_without_a_remote(folder):
    def status():
        return project_status(SubprocessTools(), folder)["git"]["is_default_branch"]

    assert status() is False
    git(folder, "switch", "-q", "main")
    assert status() is True


def test_a_main_that_was_never_pushed_can_be_pushed_after_merging(folder, tmp_path):
    bare = tmp_path / "bare.git"
    git(tmp_path, "init", "-q", "--bare", "-b", "rib-refit", str(bare))
    git(folder, "remote", "add", "origin", str(bare))
    git(folder, "push", "-q", "-u", "origin", "rib-refit")
    run(folder)
    status = project_status(SubprocessTools(), folder)["git"]
    assert status["ahead"] == 2
    assert push_preview(SubprocessTools(), folder)["ahead"] == 2
    # the remote will not delete its default branch: a hint, not a failure
    result = push(folder)
    assert result["kept_remote_branches"] == ["rib-refit"]
    assert branches(bare) == ["main", "rib-refit"]


def test_the_first_push_of_a_branch_sends_main_before_it(folder, tmp_path):
    bare = tmp_path / "bare.git"
    git(tmp_path, "init", "-q", "--bare", str(bare))
    git(folder, "remote", "add", "origin", str(bare))
    events = []
    push_project(SubprocessTools(), folder, emit=events.append, request_id="p")
    commands = [e["text"] for e in events if e.get("text", "").startswith("$ ")]
    assert commands == ["$ git push -u origin main", "$ git push -u origin rib-refit"]
    assert branches(bare) == ["main", "rib-refit"]


class GitHubDefault(SubprocessTools):
    """Real git; `gh` is played: the default branch of the bare repository."""

    def __init__(self, bare):
        super().__init__()
        self.bare, self.edits = bare, []

    def capture(self, argv, **kwargs):
        if argv[0] != "gh":
            return super().capture(argv, **kwargs)
        return CommandResult(
            0, stdout=git(self.bare, "symbolic-ref", "--short", "HEAD")
        )

    def run(self, argv, **kwargs):
        if argv[0] != "gh":
            return super().run(argv, **kwargs)
        self.edits.append(argv[-1])
        git(self.bare, "symbolic-ref", "HEAD", f"refs/heads/{argv[-1]}")
        return CommandResult(0)


def test_a_default_branch_of_ribs_own_is_replaced_and_then_removed(folder, tmp_path):
    bare = tmp_path / "bare.git"
    git(tmp_path, "init", "-q", "--bare", "-b", "rib-refit", str(bare))
    git(folder, "remote", "add", "origin", str(bare))
    git(folder, "push", "-q", "-u", "origin", "rib-refit")
    run(folder)
    tools = GitHubDefault(bare)
    result = push_project(tools, folder, emit=lambda event: None, request_id="p")
    assert tools.edits == ["main"]
    assert result["removed_remote_branches"] == ["rib-refit"]
    assert branches(bare) == ["main"]


def overview(folder):
    result = list_branches(SubprocessTools(), folder)
    return result, {row["name"]: row for row in result["branches"]}


@pytest.fixture
def chain(folder):
    """main < rib-refit < rib-refit-2, standing on rib-refit-2."""
    git(folder, "switch", "-q", "-c", "rib-refit-2")
    commit(folder, "three")
    return folder


def test_the_overview_says_what_each_branch_holds(chain):
    result, rows = overview(chain)
    assert result["main"] == "main"
    assert [r["name"] for r in result["branches"]] == [
        "main",
        "rib-refit-2",
        "rib-refit",
    ]
    assert rows["main"]["actions"] == ["switch"]
    assert rows["rib-refit-2"]["state"] == "ahead"
    assert rows["rib-refit-2"]["ahead"] == 2
    assert [c["subject"] for c in rows["rib-refit-2"]["commits"]] == ["three", "two"]
    assert rows["rib-refit-2"]["actions"] == ["merge"]
    assert rows["rib-refit"]["state"] == "inside"
    assert rows["rib-refit"]["inside"] == "rib-refit-2"
    assert rows["rib-refit"]["actions"] == ["switch"]


def test_open_changes_leave_only_commit(chain):
    (chain / "new").write_text("x")
    _, rows = overview(chain)
    assert rows["rib-refit-2"]["actions"] == ["commit"]
    assert rows["main"]["actions"] == []
    with pytest.raises(RibError) as error:
        switch_branch(SubprocessTools(), chain, "main")
    assert error.value.details["reason"] == "uncommitted_changes"


def test_merged_diverged_and_cleanup(folder):
    git(folder, "branch", "rib-refit-5", "main")
    git(folder, "switch", "-q", "main")
    commit(folder, "other")
    _, rows = overview(folder)
    assert rows["rib-refit"]["state"] == "diverged"
    assert rows["rib-refit-5"]["state"] == "merged"
    assert rows["rib-refit-5"]["actions"] == ["switch", "cleanup"]
    for name, reason in (("rib-refit", "not_merged"), ("main", "not_ribs_branch")):
        with pytest.raises(RibError) as error:
            cleanup_branch(SubprocessTools(), folder, name)
        assert error.value.details["reason"] == reason
    assert cleanup_branch(SubprocessTools(), folder, "rib-refit-5") == {
        "removed": "rib-refit-5"
    }


def test_switching_and_an_unknown_name(folder):
    assert switch_branch(SubprocessTools(), folder, "main") == {"branch": "main"}
    for name in ("nope", "--detach", None):
        with pytest.raises(RibError) as error:
            switch_branch(SubprocessTools(), folder, name)
        assert error.value.details["reason"] == "unknown_branch"


@pytest.mark.parametrize("stand_on", ["main", "rib-refit"])
def test_a_named_branch_is_merged_from_anywhere(chain, stand_on):
    git(chain, "switch", "-q", stand_on)
    tip = git(chain, "rev-parse", "rib-refit-2")
    result = merge_into_default(
        SubprocessTools(), chain, "rib-refit-2", emit=lambda e: None, request_id="r"
    )
    assert result["removed_branches"] == ["rib-refit", "rib-refit-2"]
    assert git(chain, "rev-parse", "main") == tip
    assert (chain / "three").exists()
    assert branches(chain) == ["main"]


def test_the_commit_suggestion_says_what_was_added(folder):
    manifest = folder / ".rib" / "manifest.json"
    manifest.parent.mkdir()
    text = (
        '{"options": {"ecosystems": ["node"], '
        '"template_options": {"addons": [%s], "dockerfile": %s}}}'
    )
    manifest.write_text(text % ("", "false"))
    git(folder, "add", "-A")
    git(folder, "commit", "-q", "-m", "manifest")
    manifest.write_text(text % ('"hono"', "true"))
    preview_ = commit_preview(SubprocessTools(), folder)
    assert preview_["suggested_message"] == "Add API service (Hono), Dockerfile"
