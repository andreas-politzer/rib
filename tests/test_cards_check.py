"""Checking a project from a card (docs/contract.md, section 3.11)."""

import json

from test_cards import call
from test_cards_create import server_for
from test_cards_publish import confirm_and_run, keys
from test_chatretrofit import switch
from test_mcp import DRAFT
from test_mcp import call as ask


def made(engine):
    """A project to check, and its id."""
    switch(engine)
    server = server_for(engine)
    reply = call(server, "open_project_draft", draft=DRAFT)
    assert confirm_and_run(engine, server, keys(reply))["status"] == "done"
    listed = ask(server, "list_projects")
    return server, listed["projects"][0]["id"]


def test_the_click_runs_the_checks(engine):
    server, project = made(engine)
    before = len(engine.tools.commands)
    reply = call(server, "propose_project_check", project_id=project)
    assert reply.structured_content["checks"] == ["pytest", "ruff", "ty"]
    assert len(engine.tools.commands) == before
    done = confirm_and_run(engine, server, keys(reply))
    assert done["status"] == "done" and done["result"]["all_ok"] is True


def test_the_error_lines_stay_on_the_card(engine):
    server, project = made(engine)
    engine.tools.fail[("uv", "run", "pytest")] = (1, ["\x1b[31msecret line\x1b[0m"])
    reply = call(server, "propose_project_check", project_id=project)
    done = confirm_and_run(engine, server, keys(reply))
    first = done["result"]["checks"][0]
    assert first["ok"] is False and first["tail"] == ["secret line"]
    status = ask(server, "get_project_status", project_id=project)
    assert status["last_check"]["all_ok"] is False
    assert "secret line" not in json.dumps(status)
    assert engine.proposals.list() == []


def test_without_cards_nothing_is_proposed(engine):
    _, project = made(engine)
    reply = call(server_for(engine, False), "propose_project_check", project_id=project)
    assert reply.structured_content["blocked"] == "cards_unavailable"
    assert reply.meta is None
