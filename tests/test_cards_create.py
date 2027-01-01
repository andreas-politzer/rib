"""A new project from a card (docs/contract.md, section 3.10)."""

import json

from test_cards import call, status
from test_cards_publish import confirm_and_run, keys
from test_chatretrofit import switch
from test_mcp import DRAFT

from rib import cards
from rib.mcp_server import build_server
from rib.names import derive_names


def server_for(engine, shows_cards=True):
    return build_server(
        engine,
        supports_cards=lambda ctx: shows_cards,
        spawn=lambda engine, proposal_id: None,
    )


FOLDER = derive_names(DRAFT["project_name"]).folder


def opened(engine):
    """The commands that open a program, however this system starts them."""
    started = [tuple(argv) for argv in engine.tools.started]
    return started + [c for c in engine.tools.commands if c[:2] == ("open", "-a")]


def test_without_the_switch_the_draft_only_goes_to_the_inbox(engine):
    reply = call(server_for(engine), "open_project_draft", draft=DRAFT)
    assert reply.structured_content["card"] is False
    assert reply.meta is None
    assert len(engine.store.list_inbox()) == 1


def test_without_cards_there_is_none(engine):
    switch(engine)
    reply = call(server_for(engine, False), "open_project_draft", draft=DRAFT)
    assert reply.structured_content["card"] is False and reply.meta is None


def test_the_click_generates_the_project(engine, root):
    switch(engine)
    server = server_for(engine)
    reply = call(server, "open_project_draft", draft=DRAFT)
    shown = reply.structured_content
    assert shown["card"] is True, shown
    assert str(root) not in json.dumps(shown)
    assert cards.KEY_META in reply.meta
    assert not (root / FOLDER).exists()

    done = confirm_and_run(engine, server, keys(reply))
    assert done["status"] == "done", done
    assert (root / FOLDER).is_dir()
    assert engine.store.list_inbox() == []


def test_a_card_never_publishes(engine, root):
    switch(engine)
    server = server_for(engine)
    draft = {**DRAFT, "github": {"create": True, "push": True}}
    reply = call(server, "open_project_draft", draft=draft)
    done = confirm_and_run(engine, server, keys(reply))
    assert done["status"] == "done", done
    assert done["preview"]["github_later"] is True
    assert not [c for c in engine.tools.commands if c[:1] == ("gh",)]


def test_a_changed_draft_makes_the_card_stale(engine, root):
    switch(engine)
    server = server_for(engine)
    first = call(server, "open_project_draft", draft=DRAFT)
    draft_id = first.structured_content["draft_id"]
    engine.store.update_from_app(draft_id, 1, {**DRAFT, "readme_intro": "Other."})
    done = confirm_and_run(engine, server, keys(first))
    assert done["result"]["code"] == "project_changed", done
    assert not (root / FOLDER).exists()


def test_discard_removes_the_draft_from_the_inbox(engine):
    switch(engine)
    server = server_for(engine)
    reply = call(server, "open_project_draft", draft=DRAFT)
    call(server, "card_discard", **keys(reply))
    assert status(server, keys(reply)) == "discarded"
    assert engine.store.list_inbox() == []


def test_a_failed_run_gives_the_draft_back(engine):
    switch(engine)
    server = server_for(engine)
    draft = {**DRAFT, "github": {"create": True, "push": True}}
    reply = call(server, "open_project_draft", draft=draft)
    draft_id = reply.structured_content["draft_id"]
    engine.tools.fail[("uv", "sync")] = (1, ["boom"])
    done = confirm_and_run(engine, server, keys(reply))
    assert done["status"] == "failed", done
    assert done["result"]["reopened"] is True and "boom" not in json.dumps(done)
    stored = engine.store.get(draft_id)
    assert stored["status"] == "open"
    assert stored["draft"]["github"]["create"] is True


def test_a_card_opens_only_what_was_asked_for(engine):
    switch(engine)
    server = server_for(engine)
    plain = call(server, "open_project_draft", draft=DRAFT)
    done = confirm_and_run(engine, server, keys(plain))
    assert done["status"] == "done", done
    assert done["preview"]["open"] == [] and opened(engine) == []

    wished = {**DRAFT, "project_name": "Other", "apps_to_open": ["editor"]}
    reply = call(server, "open_project_draft", draft=wished)
    done = confirm_and_run(engine, server, keys(reply))
    assert done["status"] == "done", done
    assert len(done["preview"]["open"]) == 1 and len(opened(engine)) == 1
