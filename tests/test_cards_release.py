"""GitHub repository and Docker Hub upload from a card (docs/contract.md, section 3.9).
Git is real, `gh` and `docker` are only written down."""

import json
import shutil

import pytest
from test_cards import call, status
from test_cards_publish import confirm_and_run, keys, setup
from test_refit_add import GitTools, git

from rib import chatpublish

pytestmark = pytest.mark.skipif(shutil.which("git") is None, reason="needs git")


@pytest.fixture
def tools():
    return GitTools()


def made(engine, *start):
    return [c for c in engine.tools.commands if c[: len(start)] == start]


def test_a_repository_is_created_after_the_click_only(engine, root):
    engine.tools.captures[("gh", "auth", "status")] = "signed in\n"
    _, server, pid = setup(engine, root)
    reply = call(server, "propose_github_repo", project_id=pid)
    shown = reply.structured_content
    assert shown["proposed"] is True, shown
    assert (shown["repo_name"], shown["visibility"]) == ("alpha", "private")
    assert made(engine, "gh", "repo", "create") == []
    done = confirm_and_run(engine, server, keys(reply))
    assert done["status"] == "done", done
    (argv,) = made(engine, "gh", "repo", "create")
    assert "--private" in argv


def test_a_public_repository_needs_the_tick(engine, root):
    engine.tools.captures[("gh", "auth", "status")] = "signed in\n"
    _, server, pid = setup(engine, root)
    reply = call(server, "propose_github_repo", project_id=pid, visibility="public")
    args = keys(reply)
    refused = call(server, "card_confirm", **args)
    assert refused.structured_content["error"]["code"] == "confirm_public_needed"
    assert status(server, args) == "open"
    call(server, "card_confirm", confirm_public=True, **args)
    assert status(server, args) == "running"


def test_a_bad_repository_name_is_refused(engine, root):
    _, server, pid = setup(engine, root)
    reply = call(server, "propose_github_repo", project_id=pid, repo_name="a b")
    assert reply.structured_content["ok"] is False
    assert reply.meta is None


def test_the_hub_name_goes_to_the_card_only(engine, root, monkeypatch):
    _, server, pid = setup(engine, root)
    preview = {
        "images": [{"image": "alpha"}],
        "missing": [],
        "hub_signed_in": True,
        "hub_user": "someone",
        "blocked": None,
    }
    sent = []
    monkeypatch.setattr(
        chatpublish.docker_publish, "docker_preview", lambda *_: dict(preview)
    )

    def push(*args, **_):
        sent.append(args[4])
        return {"image_refs": ["someone/alpha:latest"], "unchanged": False}

    monkeypatch.setattr(chatpublish.docker_publish, "push_docker_project", push)
    reply = call(server, "propose_docker_push", project_id=pid)
    shown = reply.structured_content
    assert shown["proposed"] is True, shown
    assert "someone" not in json.dumps(shown)
    assert sent == []
    done = confirm_and_run(engine, server, keys(reply))
    assert done["status"] == "done", done
    assert sent == ["someone"]


def test_a_changed_file_stops_the_upload(engine, root, monkeypatch):
    project, server, pid = setup(engine, root)
    preview = {
        "images": [{"image": "alpha"}],
        "missing": [],
        "hub_signed_in": True,
        "hub_user": "someone",
        "blocked": None,
    }
    monkeypatch.setattr(
        chatpublish.docker_publish, "docker_preview", lambda *_: dict(preview)
    )
    (project / "notes.txt").write_text("shown", encoding="utf-8")
    assert git(project, "status", "--porcelain")
    reply = call(server, "propose_docker_push", project_id=pid)
    (project / "notes.txt").write_text("other", encoding="utf-8")
    done = confirm_and_run(engine, server, keys(reply))
    assert done["result"]["code"] == "project_changed", done
