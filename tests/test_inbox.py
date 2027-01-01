"""The app's inbox of chat proposals (docs/contract.md, section 3.5)."""

from __future__ import annotations

from typing import Any

import pytest

from rib import cardrun
from rib.engine import Engine


def call(engine: Engine, kind: str, **fields: Any) -> dict[str, Any]:
    return engine.handle({"v": 1, "id": "i", "type": kind, **fields})[-1]


@pytest.fixture
def started(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    seen: list[str] = []
    monkeypatch.setattr(cardrun, "spawn", lambda engine, pid: seen.append(pid))
    return seen


def save(engine: Engine, kind: str, path: str = "/p/a", **changes: Any) -> str:
    return engine.proposals.save(
        path, "a", changes, kind=kind, preview={"branch": "x"}, fingerprint="f"
    )


def listed(engine: Engine) -> list[dict[str, Any]]:
    return call(engine, "list_inbox")["proposals"]


def test_open_and_failed_ones_of_all_kinds_but_checks_and_projects(
    engine: Engine, started: list[str]
) -> None:
    kinds = ["retrofit", "commit", "push", "merge", "pull_request", "github", "docker"]
    for kind in [*kinds, "check", "project"]:
        save(engine, kind)
    found = listed(engine)
    assert sorted(item["kind"] for item in found) == sorted(kinds)
    assert all(item["status"] == "open" for item in found)
    assert all(item["preview"] == {"branch": "x"} for item in found)
    assert "fingerprint" not in found[0] and "key_hash" not in found[0]


def test_confirmed_ones_leave_and_failed_ones_come_back(
    engine: Engine, started: list[str]
) -> None:
    proposal = save(engine, "commit", message="m", files=[])
    assert call(engine, "confirm_proposal", proposal_id=proposal)["status"] == "running"
    assert started == [proposal] and listed(engine) == []
    again = call(engine, "confirm_proposal", proposal_id=proposal)
    assert again["code"] == "proposal_used" and started == [proposal]
    engine.proposals.finish(proposal, "failed", {"code": "project_changed"})
    assert listed(engine)[0]["result"] == {"code": "project_changed"}
    got = call(engine, "get_proposal", proposal_id=proposal)
    assert got["status"] == "failed"
    assert call(engine, "discard_proposal", proposal_id=proposal)["ok"]
    assert listed(engine) == []


def test_confirmed_on_the_card_never_shows(engine: Engine) -> None:
    proposal = save(engine, "push")
    engine.proposals.claim(proposal, engine.proposals.add_key(proposal))
    assert listed(engine) == []
    engine.proposals.finish(proposal, "done", {})
    assert listed(engine) == []


def test_a_public_repository_needs_its_tick(engine: Engine, started: list[str]) -> None:
    proposal = save(engine, "github", visibility="public")
    refused = call(engine, "confirm_proposal", proposal_id=proposal)
    assert refused["code"] == "confirm_public_needed" and not started
    done = call(engine, "confirm_proposal", proposal_id=proposal, confirm_public=True)
    assert done["status"] == "running" and started == [proposal]


def test_unknown_proposal(engine: Engine) -> None:
    for kind in ("get_proposal", "confirm_proposal"):
        answer = call(engine, kind, proposal_id="p-000000000000")
        assert answer["code"] == "proposal_gone"
