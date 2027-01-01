"""Merge and pull request from a card (docs/contract.md, section 3.8). Git is real,
`gh` is only written down."""

import json
import shutil

import pytest
from test_cards import call, status
from test_cards_publish import confirm_and_run, keys, setup
from test_refit_add import GitTools, git

pytestmark = pytest.mark.skipif(shutil.which("git") is None, reason="needs git")


@pytest.fixture
def tools():
    return GitTools()


def branch_with_commit(project, name="rib-refit"):
    git(project, "switch", "-q", "-c", name)
    (project / "notes.txt").write_text("mine", encoding="utf-8")
    git(project, "add", "notes.txt")
    git(project, "commit", "-q", "-m", "Add notes")


def on_github(engine, project, name="rib-refit"):
    """A pushed branch of a GitHub repository, without any network."""
    engine.tools.captures[("gh", "auth", "status")] = "signed in\n"
    git(project, "remote", "add", "origin", "https://github.com/someone/alpha.git")
    git(project, "update-ref", "refs/remotes/origin/main", "main")
    git(project, "update-ref", f"refs/remotes/origin/{name}", name)
    git(project, "branch", f"--set-upstream-to=origin/{name}", name)


def test_a_merge_runs_after_the_click_only(engine, root):
    project, server, pid = setup(engine, root)
    branch_with_commit(project)
    before = git(project, "rev-parse", "main")
    reply = call(server, "propose_merge", project_id=pid)
    shown = reply.structured_content
    assert shown["proposed"] is True, shown
    assert (shown["target"], shown["commits"]) == ("main", 1)
    assert git(project, "rev-parse", "main") == before

    done = confirm_and_run(engine, server, keys(reply))
    assert done["status"] == "done", done
    assert done["result"]["removed_branches"] == ["rib-refit"]
    assert git(project, "log", "-1", "--format=%s", "main") == "Add notes"


def test_a_commit_after_the_merge_card_stops_the_merge(engine, root):
    project, server, pid = setup(engine, root)
    branch_with_commit(project)
    before = git(project, "rev-parse", "main")
    reply = call(server, "propose_merge", project_id=pid)
    (project / "later.txt").write_text("x", encoding="utf-8")
    git(project, "add", "later.txt")
    git(project, "commit", "-q", "-m", "later")
    done = confirm_and_run(engine, server, keys(reply))
    assert done["result"]["code"] == "project_changed", done
    assert git(project, "rev-parse", "main") == before


def test_nothing_to_merge_on_the_default_branch(engine, root):
    _, server, pid = setup(engine, root)
    reply = call(server, "propose_merge", project_id=pid)
    assert reply.structured_content["blocked"] == "default_branch"
    assert reply.meta is None


def test_a_pull_request_is_created_after_the_click(engine, root):
    project, server, pid = setup(engine, root)
    branch_with_commit(project)
    on_github(engine, project)
    reply = call(server, "propose_pull_request", project_id=pid, body="Why")
    shown = reply.structured_content
    assert shown["proposed"] is True, shown
    # Neither the address nor the commit subject goes to the model.
    assert "someone" not in json.dumps(shown)
    assert "Add notes" not in json.dumps(shown)
    args = keys(reply)
    assert status(server, args) == "open"
    assert not [c for c in engine.tools.commands if c[:3] == ("gh", "pr", "create")]

    done = confirm_and_run(engine, server, args)
    assert done["status"] == "done", done
    assert done["changes"]["title"] == "Add notes"
    (made,) = [c for c in engine.tools.commands if c[:3] == ("gh", "pr", "create")]
    assert made[made.index("--base") + 1] == "main"
    assert made[made.index("--body") + 1] == "Why"


def test_an_unpushed_branch_gets_no_pull_request_card(engine, root):
    project, server, pid = setup(engine, root)
    branch_with_commit(project)
    on_github(engine, project)
    (project / "later.txt").write_text("x", encoding="utf-8")
    git(project, "add", "later.txt")
    git(project, "commit", "-q", "-m", "later")
    reply = call(server, "propose_pull_request", project_id=pid)
    assert reply.structured_content["blocked"] == "not_pushed"
    assert reply.meta is None
