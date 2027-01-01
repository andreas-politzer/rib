"""Commit and push from a card (docs/contract.md, section 3.7), with real git and a
bare repository on disk as the remote."""

import json
import shutil

import pytest
from test_cards import call, server_for, status
from test_chatretrofit import inbox, only_project, switch
from test_refit_add import GitTools, committed_project, git

from rib import cardrun, cards

pytestmark = pytest.mark.skipif(shutil.which("git") is None, reason="needs git")


@pytest.fixture
def tools():
    return GitTools()


def setup(engine, root):
    project = committed_project(root)
    git(project, "config", "user.name", "Test")
    git(project, "config", "user.email", "test@example.com")
    engine.tools.captures[("git", "config", "user.name")] = "Test\n"
    switch(engine)
    server = server_for(engine, [])
    return project, server, only_project(server)


def keys(reply):
    return {
        "proposal_id": reply.meta[cards.PROPOSAL_META],
        "key": reply.meta[cards.KEY_META],
    }


def confirm_and_run(engine, server, args):
    call(server, "card_confirm", **args)
    cardrun.run(engine, args["proposal_id"])
    return call(server, "card_status", **args).structured_content


def add_remote(project, tmp_path):
    bare = tmp_path / "remote.git"
    git(tmp_path, "init", "--bare", "-b", "main", str(bare))
    git(project, "remote", "add", "origin", str(bare))
    return bare


def test_a_commit_takes_the_shown_files_and_holds_back_keys(engine, root, tmp_path):
    project, server, pid = setup(engine, root)
    (project / "notes.txt").write_text("mine", encoding="utf-8")
    (project / "secret.txt").write_text("TOKEN=1", encoding="utf-8")
    head = git(project, "rev-parse", "HEAD")
    reply = call(server, "propose_commit", project_id=pid, message="Add notes")
    shown = reply.structured_content
    assert shown["proposed"] is True, shown
    assert [f["path"] for f in shown["files"]] == ["notes.txt"]
    assert shown["held_back"] == ["secret.txt"]
    assert str(tmp_path) not in json.dumps(shown)
    assert git(project, "rev-parse", "HEAD") == head
    assert [item["kind"] for item in inbox(engine)] == ["commit"]

    done = confirm_and_run(engine, server, keys(reply))
    assert done["status"] == "done", done
    assert inbox(engine) == []
    assert git(project, "log", "-1", "--format=%s").strip() == "Add notes"
    assert git(project, "status", "--porcelain").strip() == "?? secret.txt"


def test_a_file_changed_after_the_preview_stops_the_commit(engine, root):
    project, server, pid = setup(engine, root)
    (project / "notes.txt").write_text("shown", encoding="utf-8")
    head = git(project, "rev-parse", "HEAD")
    reply = call(server, "propose_commit", project_id=pid, message="Add notes")
    (project / "notes.txt").write_text("something else", encoding="utf-8")
    done = confirm_and_run(engine, server, keys(reply))
    assert done["result"]["code"] == "project_changed", done
    assert git(project, "rev-parse", "HEAD") == head
    assert git(project, "diff", "--cached", "--name-only") == ""


def test_a_push_goes_out_only_after_the_click(engine, root, tmp_path):
    project, server, pid = setup(engine, root)
    bare = add_remote(project, tmp_path)
    reply = call(server, "propose_push", project_id=pid)
    assert reply.structured_content["proposed"] is True, reply
    assert str(tmp_path) not in json.dumps(reply.structured_content)
    assert git(bare, "for-each-ref") == ""
    done = confirm_and_run(engine, server, keys(reply))
    assert done["status"] == "done", done
    assert git(bare, "rev-parse", "main") == git(project, "rev-parse", "HEAD")


def test_a_commit_after_the_push_card_stops_the_push(engine, root, tmp_path):
    project, server, pid = setup(engine, root)
    bare = add_remote(project, tmp_path)
    reply = call(server, "propose_push", project_id=pid)
    (project / "later.txt").write_text("x", encoding="utf-8")
    git(project, "add", "later.txt")
    git(project, "commit", "-m", "later")
    done = confirm_and_run(engine, server, keys(reply))
    assert done["result"]["code"] == "project_changed", done
    assert git(bare, "for-each-ref") == ""


def test_a_push_card_does_not_end_a_commit_card(engine, root, tmp_path):
    project, server, pid = setup(engine, root)
    add_remote(project, tmp_path)
    (project / "notes.txt").write_text("mine", encoding="utf-8")
    commit = call(server, "propose_commit", project_id=pid, message="Add notes")
    call(server, "propose_push", project_id=pid)
    assert status(server, keys(commit)) == "open"


def test_without_cards_nothing_is_proposed(engine, root):
    project, _, pid = setup(engine, root)
    (project / "notes.txt").write_text("mine", encoding="utf-8")
    server = server_for(engine, [], shows_cards=False)
    reply = call(server, "propose_commit", project_id=pid, message="Add notes")
    assert reply.structured_content["blocked"] == "cards_unavailable"
    assert reply.meta is None and not list(engine.proposals.root.glob("p-*.json"))
