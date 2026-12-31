"""Proposals from a chat (docs/contract.md, section 3.5), with real git."""

import asyncio
import json
import shutil
from datetime import UTC, datetime, timedelta

import pytest
from test_refit_add import GitTools, committed_project, git

from rib import chatread
from rib.mcp_server import build_server

pytestmark = pytest.mark.skipif(shutil.which("git") is None, reason="needs git")


@pytest.fixture
def tools():
    return GitTools()


def switch(engine, on=True):
    engine.handle(
        {"v": 1, "id": "s", "type": "save_settings", "chat_reads_projects": on}
    )


def call(server, name, **arguments):
    result = asyncio.run(server.call_tool(name, arguments))
    assert not result.is_error
    return result.structured_content


def only_project(server):
    return call(server, "list_projects")["projects"][0]["id"]


def test_the_preview_writes_nothing_and_names_no_path(engine, root, tmp_path):
    project = committed_project(root)
    switch(engine)
    server = build_server(engine)
    reply = call(
        server,
        "preview_retrofit",
        project_id=only_project(server),
        changes={"options": ["ci"]},
    )
    assert reply["ok"] is True, reply
    assert ".github/workflows/ci.yml" in reply["would_add"]
    assert str(tmp_path) not in json.dumps(reply)
    assert git(project, "status", "--porcelain") == ""


def inbox(engine):
    return engine.handle({"v": 1, "id": "i", "type": "list_inbox"})[-1]["retrofits"]


def propose(server, changes):
    return call(
        server, "propose_retrofit", project_id=only_project(server), changes=changes
    )


def test_a_proposal_lands_in_the_inbox_and_changes_nothing(engine, root, tmp_path):
    project = committed_project(root)
    head = git(project, "rev-parse", "HEAD")
    switch(engine)
    server = build_server(engine)
    reply = propose(server, {"options": ["ci"]})
    assert reply["ok"] is True and reply["proposed"] is True, reply
    assert str(tmp_path) not in json.dumps(reply)
    assert git(project, "rev-parse", "HEAD") == head
    assert git(project, "status", "--porcelain") == ""
    assert git(project, "branch", "--list", "rib-refit") == ""
    (waiting,) = inbox(engine)
    assert waiting["changes"] == {"options": ["ci"]}
    assert waiting["path"] == str(project)


def test_a_new_proposal_replaces_the_old_one_and_can_be_discarded(engine, root):
    committed_project(root)
    switch(engine)
    server = build_server(engine)
    propose(server, {"options": ["ci"]})
    second = propose(server, {"license": "MIT"})
    (waiting,) = inbox(engine)
    assert waiting["proposal_id"] == second["proposal_id"]
    engine.handle(
        {
            "v": 1,
            "id": "d",
            "type": "discard_retrofit_proposal",
            "proposal_id": second["proposal_id"],
        }
    )
    assert inbox(engine) == []


def test_an_old_proposal_disappears(engine, root):
    committed_project(root)
    switch(engine)
    propose(build_server(engine), {"options": ["ci"]})
    engine.proposals._now = lambda: datetime.now(UTC) + timedelta(days=8)
    assert inbox(engine) == []


def test_a_blocked_change_is_not_proposed(engine, root, tmp_path):
    project = committed_project(root)
    (project / "notes.txt").write_text("mine", encoding="utf-8")
    switch(engine)
    reply = propose(build_server(engine), {"options": ["ci"]})
    assert reply["proposed"] is False and reply["blocked"] == "dirty", reply
    assert str(tmp_path) not in json.dumps(reply)
    assert inbox(engine) == []


@pytest.mark.parametrize("field", ["extra_packages", "frontend_extra_packages", "path"])
def test_a_chat_cannot_name_packages_of_its_own(engine, root, field):
    committed_project(root)
    switch(engine)
    server = build_server(engine)
    for tool in ("preview_retrofit", "propose_retrofit"):
        reply = call(
            server,
            tool,
            project_id=only_project(server),
            changes={field: ["left-pad"]},
        )
        assert reply["error"]["code"] == "invalid_request", reply
    assert inbox(engine) == []


def test_agreeing_to_reading_only_is_not_enough(engine):
    (engine.settings_path.parent / "chat.yaml").write_text(
        "read_projects: true\nsecret: " + "a" * 32 + "\n", encoding="utf-8"
    )
    server = build_server(engine)
    for name, arguments in (
        ("list_projects", {}),
        ("propose_retrofit", {"project_id": "p-000000000000", "changes": {}}),
    ):
        reply = call(server, name, **arguments)
        assert reply["error"]["code"] == "project_reading_disabled", name
    switch(engine)
    assert chatread.reading_allowed(engine.settings_path)


def test_a_desktop_identifier_is_checked_before_it_reaches_a_file(engine, root):
    committed_project(root, ecosystems=("python", "frontend"))
    switch(engine)
    server = build_server(engine)
    reply = call(
        server,
        "preview_retrofit",
        project_id=only_project(server),
        changes={"ecosystems": ["desktop"], "desktop_identifier": 'com.a"b'},
    )
    assert reply["error"]["code"] == "invalid_request", reply
