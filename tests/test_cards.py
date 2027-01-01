"""The confirmation card (docs/contract.md, section 3.6), with real git."""

import asyncio
import json
import shutil
from datetime import UTC, datetime, timedelta

import pytest
from test_chatretrofit import inbox, only_project, switch
from test_refit_add import GitTools, committed_project, git

from rib import cardrun, cards
from rib.mcp_server import build_server

pytestmark = pytest.mark.skipif(shutil.which("git") is None, reason="needs git")


@pytest.fixture
def tools():
    return GitTools()


def server_for(engine, started, *, shows_cards=True):
    return build_server(
        engine,
        supports_cards=lambda ctx: shows_cards,
        spawn=lambda engine, proposal_id: started.append(proposal_id),
    )


def call(server, name, **arguments):
    return asyncio.run(server.call_tool(name, arguments))


def proposed(engine, root, started, changes=None):
    project = committed_project(root)
    switch(engine)
    server = server_for(engine, started)
    reply = call(
        server,
        "propose_retrofit",
        project_id=only_project(server),
        changes=changes or {"options": ["ci"]},
    )
    assert reply.structured_content["proposed"] is True, reply
    args = {
        "proposal_id": reply.meta[cards.PROPOSAL_META],
        "key": reply.meta[cards.KEY_META],
    }
    return project, server, reply, args


def status(server, args):
    return call(server, "card_status", **args).structured_content["status"]


def test_the_model_sees_no_key(engine, root):
    started = []
    _, _, reply, args = proposed(engine, root, started)
    assert args["key"] not in json.dumps(reply.structured_content)
    assert args["key"] not in reply.content[0].text
    stored = (engine.proposals.root / f"{args['proposal_id']}.json").read_text()
    assert args["key"] not in stored


def test_only_the_card_gets_the_card_tools(engine):
    server = server_for(engine, [])
    tools = {t.name: t for t in asyncio.run(server.list_tools())}
    for name in ("card_status", "card_confirm", "card_discard"):
        assert tools[name].meta["ui"]["visibility"] == ["app"], name


def test_one_click_runs_the_retrofit_once(engine, root, tmp_path):
    started = []
    project, server, _, args = proposed(engine, root, started)
    assert status(server, args) == "open"
    first = call(server, "card_confirm", **args)
    assert first.structured_content["status"] == "running", first
    again = call(server, "card_confirm", **args)
    assert again.is_error
    assert again.structured_content["error"]["code"] == "proposal_used"
    assert started == [args["proposal_id"]]
    assert inbox(engine) == []

    assert cardrun.run(engine, args["proposal_id"]) == 0
    assert cardrun.run(engine, args["proposal_id"]) == 1
    reply = call(server, "card_status", **args).structured_content
    assert reply["status"] == "done", reply
    assert reply["result"]["branch"] == "rib-refit"
    assert (project / ".github/workflows/ci.yml").is_file()
    assert str(tmp_path) not in json.dumps(reply)


def test_a_wrong_key_does_nothing(engine, root):
    started = []
    _, server, _, args = proposed(engine, root, started)
    for name in ("card_status", "card_confirm", "card_discard"):
        reply = call(server, name, proposal_id=args["proposal_id"], key="0" * 32)
        assert reply.is_error, name
        assert reply.structured_content["error"]["code"] == "proposal_gone"
    assert started == [] and len(inbox(engine)) == 1


def test_a_chat_without_cards_gets_no_key_and_cannot_confirm(engine, root):
    started = []
    _, _, _, args = proposed(engine, root, started)
    server = server_for(engine, started, shows_cards=False)
    reply = call(server, "card_confirm", **args)
    assert reply.structured_content["error"]["code"] == "cards_unavailable"
    plain = call(
        server,
        "propose_retrofit",
        project_id=only_project(server),
        changes={"options": ["ci"]},
    )
    assert plain.structured_content["proposed"] is True and plain.meta is None
    assert started == []


def test_a_commit_after_the_preview_stops_the_run(engine, root):
    started = []
    project, server, _, args = proposed(engine, root, started)
    call(server, "card_confirm", **args)
    (project / "notes.txt").write_text("new", encoding="utf-8")
    git(project, "add", "notes.txt")
    git(project, "commit", "-m", "later")
    assert cardrun.run(engine, args["proposal_id"]) == 1
    reply = call(server, "card_status", **args).structured_content
    assert reply["result"]["code"] == "project_changed", reply
    assert git(project, "branch", "--list", "rib-refit") == ""


def test_discard_and_replace_end_a_card(engine, root):
    started = []
    _, server, _, args = proposed(engine, root, started)
    call(
        server,
        "propose_retrofit",
        project_id=only_project(server),
        changes={"license": "MIT"},
    )
    assert status(server, args) == "replaced"
    assert call(server, "card_confirm", **args).is_error

    (waiting,) = inbox(engine)
    engine.proposals.discard(waiting["proposal_id"])
    assert inbox(engine) == [] and started == []


def test_a_run_that_died_does_not_stay_running(engine, root):
    started = []
    _, server, _, args = proposed(engine, root, started)
    call(server, "card_confirm", **args)
    with engine.proposals.running(args["proposal_id"]) as record:
        assert record is not None
        assert status(server, args) == "running"
    # The process ended without reporting a result.
    reply = call(server, "card_status", **args).structured_content
    assert reply["status"] == "failed" and reply["result"]["code"] == "interrupted"


def test_a_run_that_never_started_fails_after_a_while(engine, root):
    started = []
    _, server, _, args = proposed(engine, root, started)
    call(server, "card_confirm", **args)
    assert status(server, args) == "running"
    engine.proposals._now = lambda: datetime.now(UTC) + timedelta(minutes=5)
    assert status(server, args) == "failed"


def test_the_card_is_served(engine):
    server = server_for(engine, [])
    (content,) = asyncio.run(server.read_resource(cards.URI))
    assert content.mime_type == "text/html;profile=mcp-app"
    assert "card_confirm" in content.content


def test_a_license_without_a_git_user_name_is_a_warning(engine, root):
    project = committed_project(root)
    switch(engine)
    for prefix in [p for p in engine.tools.captures if "user.name" in p]:
        del engine.tools.captures[prefix]
    reply = call(
        server_for(engine, []),
        "preview_retrofit",
        project_id=only_project(server_for(engine, [])),
        changes={"license": "MIT"},
    ).structured_content
    assert reply["ok"] is True, reply
    assert project.is_dir()
