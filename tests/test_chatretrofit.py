"""Retrofit from a chat (docs/contract.md, section 3.5), with real git."""

import asyncio
import json
import shutil

import pytest
from test_refit_add import GitTools, committed_project, git

from rib import chatread, chatretrofit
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


def test_a_retrofit_runs_on_its_own_branch_without_a_commit(engine, root, tmp_path):
    project = committed_project(root)
    head = git(project, "rev-parse", "HEAD")
    switch(engine)
    server = build_server(engine)
    reply = call(
        server,
        "retrofit_project",
        project_id=only_project(server),
        changes={"options": ["ci"]},
    )
    assert reply["ok"] is True and reply["state"] == "done", reply
    assert reply["branch"] == "rib-refit"
    assert git(project, "rev-parse", "HEAD") == head
    assert (project / ".github/workflows/ci.yml").is_file()
    assert str(tmp_path) not in json.dumps(reply)


def test_a_long_run_answers_running_and_is_picked_up(engine, root, monkeypatch):
    committed_project(root)
    switch(engine)
    server = build_server(engine)
    project_id = only_project(server)
    monkeypatch.setattr(chatretrofit, "WAIT_SECONDS", 0)
    started = call(
        server, "retrofit_project", project_id=project_id, changes={"options": ["ci"]}
    )
    assert started["state"] in ("running", "done")
    monkeypatch.setattr(chatretrofit, "WAIT_SECONDS", 60)
    ended = call(server, "get_retrofit_status", job_id=started["job_id"])
    assert ended["state"] == "done", ended


@pytest.mark.parametrize("field", ["extra_packages", "frontend_extra_packages", "path"])
def test_a_chat_cannot_name_packages_of_its_own(engine, root, field):
    project = committed_project(root)
    switch(engine)
    server = build_server(engine)
    for tool in ("preview_retrofit", "retrofit_project"):
        reply = call(
            server,
            tool,
            project_id=only_project(server),
            changes={field: ["left-pad"]},
        )
        assert reply["error"]["code"] == "invalid_request", reply
    assert git(project, "branch", "--list", "rib-refit") == ""


def test_an_unfinished_tree_is_refused_without_program_output(engine, root, tmp_path):
    project = committed_project(root)
    (project / "notes.txt").write_text("mine", encoding="utf-8")
    switch(engine)
    server = build_server(engine)
    reply = call(
        server,
        "retrofit_project",
        project_id=only_project(server),
        changes={"options": ["ci"]},
    )
    assert reply["state"] == "failed"
    assert reply["error"]["details"]["reason"] == "dirty"
    assert str(tmp_path) not in json.dumps(reply)


def test_agreeing_to_reading_only_is_not_enough(engine):
    (engine.settings_path.parent / "chat.yaml").write_text(
        "read_projects: true\nsecret: " + "a" * 32 + "\n", encoding="utf-8"
    )
    server = build_server(engine)
    for name, arguments in (
        ("list_projects", {}),
        ("retrofit_project", {"project_id": "p-000000000000", "changes": {}}),
        ("get_retrofit_status", {"job_id": "r-000000000000"}),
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
